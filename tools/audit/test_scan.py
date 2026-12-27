"""Run with python3 -m unittest discover -s tools/audit."""

import json
import unittest
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from scan import FLOW, INCOME, TEMPORARY, conflicts, scan, screen

ROOT = Path(__file__).resolve().parents[2]
AS_OF = date(2026, 12, 26)


def load(name):
    return json.loads((ROOT / name).read_text())


class ScreeningTest(unittest.TestCase):
    def setUp(self):
        self.facts = {}
        self.fact("Assets", 100_000)

    def fact(self, name, value, *, currency="USD", **fields):
        item = dict(
            accn="a", form="10-Q", end="2026-09-30", filed="2026-11-01", val=value
        )
        item.update(fields)
        tag = self.facts.setdefault(name, {"units": {}})
        tag["units"].setdefault(currency, []).append(item)

    def result_row(self):
        return screen({"us-gaap": self.facts}, AS_OF)

    def test_ignores_partial_or_ambiguous_values(self):
        self.fact("Liabilities", 10_000)
        self.fact("StockholdersEquity", 1, currency="CAD")
        self.fact("StockholdersEquity", 2, accn="other")
        self.fact("StockholdersEquity", 3, end="2025-12-31")
        self.fact("StockholdersEquity", 4, filed="2026-11-02")
        self.fact("Cash", 100)
        self.fact("Cash", 110_000)
        r = self.result_row()
        self.assertIn("missing", r)
        self.assertNotIn("cash", r)
        self.assertNotIn("equity", r)
        self.assertNotIn("flags", r)
        self.fact("Assets", 110_000)
        self.assertEqual(self.result_row()["missing"], "Ambiguous assets")

    def test_same_period_outflow_strict_threshold_and_repeat(self):
        self.fact(INCOME[0], 5, start="2026-07-01")
        self.fact(FLOW[0], -5000, start="2026-01-01")
        self.assertNotIn("flow", self.result_row())
        self.fact(FLOW[0], -1000, start="2026-07-01")
        self.assertNotIn("flags", self.result_row())
        self.fact(INCOME[0], 35, start="2026-01-01")
        prior = dict(accn="b", filed="2025-11-01", end="2025-09-30")
        self.fact("Assets", 50_000, **prior)
        self.fact(INCOME[0], 10, **prior, start="2025-01-01")
        self.fact(FLOW[0], -510, **prior, start="2025-01-01")
        r = self.result_row()
        self.assertEqual(r["flags"], ["outflow", "repeat"])
        self.assertEqual(r["earnings"], 35)
        self.assertEqual(r["prior"]["accession"], "b")
        self.assertEqual(r["prior"]["assets"], 50_000)

    def test_rounding_and_signed_matches(self):
        self.fact("Liabilities", 40_000)
        self.fact("StockholdersEquity", 59_900)
        self.assertNotIn("flags", self.result_row())
        self.fact(
            "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
            60_300,
        )
        self.fact(TEMPORARY[0], -300)
        r = self.result_row()
        self.assertEqual(r["flags"], ["gap"])
        self.assertEqual(r["gap"], -300)
        self.assertEqual(r["match"], TEMPORARY[0])

    def test_parts_and_totals(self):
        self.assertEqual(
            conflicts(dict(assets=100, current=80, cash=40, total=100, equity=-10)), []
        )
        self.assertEqual(
            len(conflicts(dict(assets=100, current=90, cash=99, total=10))), 2
        )
        self.assertEqual(len(conflicts(dict(assets=100, current=120, cash=110))), 2)
        self.assertEqual(
            len(conflicts(dict(assets=100, currentLiabilities=51, liabilities=50))), 1
        )

    def test_alternative_tags_do_not_erase_the_original_problem(self):
        self.fact("CashAndCashEquivalentsAtCarryingValue", 250_000)
        self.fact("Cash", 1_000)
        self.fact("Liabilities", 90_000)
        self.fact("StockholdersEquity", 10_000)
        self.fact(
            "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
            -50,
        )
        row = self.result_row()
        self.assertEqual(row["otherCash"], 1_000)
        self.assertEqual(row["otherEquity"], 10_000)
        self.assertEqual(row["flags"], ["totals", "gap"])

    def test_currency_and_amendment(self):
        self.fact("Assets", 1000, currency="EUR", form="20-F/A", filed="2026-11-10")
        self.fact(
            "CurrentAssets", 1001, currency="EUR", form="20-F/A", filed="2026-11-10"
        )
        row = screen({"ifrs-full": self.facts}, AS_OF)
        self.assertEqual(row["flags"], ["totals"])
        self.assertEqual(row["currency"], "EUR")
        self.assertEqual(row["form"], "20-F/A")
        self.assertIn("missing", screen({"ifrs-full": self.facts}, date(2028, 1, 1)))

    def test_dual_currency_statements_and_interim_fallback(self):
        self.fact("Assets", 600_000, currency="CNY")
        self.fact("Cash", 150_000, currency="CNY")
        self.fact("Liabilities", 350_000, currency="CNY")
        self.fact("StockholdersEquity", 250_000, currency="CNY")
        row = self.result_row()
        self.assertEqual(row["currency"], "CNY")
        self.assertNotIn("flags", row)
        self.fact("Assets", 500, form="6-K", filed="2026-11-15")
        self.fact("Cash", 600, form="6-K", filed="2026-11-15")
        self.assertEqual(self.result_row()["form"], "10-Q")
        fallback = screen({"us-gaap": self.facts}, date(2027, 11, 10))
        self.assertEqual(fallback["form"], "6-K")
        self.assertEqual(fallback["flags"], ["totals"])

    def test_join_by_issuer_including_absent_files(self):
        directory = {"data": [[1, "One", "ONE", "NYSE"], [1, "One", "ONE-A", "NYSE"]]}
        tickers = {"0": dict(cik_str=2, title="Two", ticker="TWO")}
        with TemporaryDirectory() as tmp:
            archive = Path(tmp) / "facts.zip"
            with ZipFile(archive, "w") as z:
                data = dict(cik="0000000001", facts={"us-gaap": self.facts})
                z.writestr("CIK0000000001.json", json.dumps(data))
            rows = scan(directory, archive, AS_OF, tickers)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["tickers"], ["ONE", "ONE-A"])
        self.assertEqual(rows[1]["missing"], "No SEC facts")

    def test_other_filers_and_incomplete_records(self):
        directory = {"data": [[1, "One", "ONE", "NYSE"], [2, "Two", "TWO", "OTC"]]}
        self.fact("Cash", 200_000)
        with TemporaryDirectory() as tmp:
            archive = Path(tmp) / "facts.zip"
            with ZipFile(archive, "w") as z:
                data = dict(entityName="Another issuer", facts={"us-gaap": self.facts})
                z.writestr("CIK0000000001.json", "{}")
                z.writestr("CIK0000000002.json", json.dumps(data))
                z.writestr("CIK0000000003.json", json.dumps(dict(data, cik=3)))
            rows = scan(directory, archive, AS_OF)
        self.assertEqual(rows[0]["missing"], "No SEC facts")
        self.assertEqual(rows[1]["missing"], "Missing SEC identifier")
        self.assertEqual(rows[2]["tickers"], [])
        self.assertEqual(rows[2]["flags"], ["totals"])


class SnapshotTest(unittest.TestCase):
    def test_evidence(self):
        companies = load("scan.json")["companies"]
        self.assertEqual(len(companies), len({r["cik"] for r in companies}))
        by_accession = {r["accession"]: r for r in companies if "accession" in r}
        for row in companies:
            flags = row.get("flags", [])
            self.assertFalse(row.get("missing") and flags)
            self.assertEqual("totals" in flags, bool(row.get("conflicts")))
            if "gap" in flags:
                self.assertEqual(
                    row["assets"] - row["liabilities"] - row["equity"], row["gap"]
                )
                self.assertGreater(abs(row["gap"]), row["tolerance"])
            for r in [row, row.get("prior")]:
                if not r or "earnings" not in r:
                    continue
                expected = r["earnings"] > 0 and 0 < r["assets"] < -100 * r["flow"]
                self.assertEqual(
                    ("outflow" if r is row else "repeat") in flags, expected
                )
        for accession, note in load("research.json").items():
            # A refresh can supersede a note. It must never move to the new filing.
            self.assertIn("/" + accession.replace("-", "") + "/", note["url"])
            if accession not in by_accession:
                continue
            r = by_accession[accession]
            self.assertEqual(note["cik"], r["cik"])
            if "ticker" in note:
                self.assertIn(note["ticker"], r["tickers"])
            self.assertIn("flags", r)
            self.assertIn(
                f"/data/{r['cik']}/{accession.replace('-', '')}/", note["url"]
            )

    def test_chart_and_filing_tie_out(self):
        filings = load("filings.json")
        prices = load("prices.json")
        lines = load("lines.json")
        self.assertEqual(len(filings), len({r["ticker"] for r in filings}))
        self.assertEqual(set(prices), {r["accession"] for r in filings})
        for row in filings:
            accession = row["accession"]
            v = row["values"]
            self.assertEqual(
                row["difference"], v["assets"] - v["liabilities"] - v["equity"]
            )
            if abs(row["difference"]) > row["tolerance"]:
                line = row.get("ownership") or lines[accession]
                self.assertEqual(line["amount"], row["difference"])
                self.assertTrue(line["anchor"])
            else:
                self.assertGreater(v["earnings"], 0)
                self.assertGreater(-100 * v["cash"], v["assets"])
            p = prices[accession]
            for key in ("ticker", "filed"):
                self.assertEqual(row[key], p[key])
            self.assertEqual(p["dates"], sorted(set(p["dates"])))
            self.assertEqual(len(p["dates"]), 21)
            self.assertGreater(p["dates"][0], p["filed"])
            for key in ("stock", "market"):
                self.assertEqual(len(p[key]), 21)
                self.assertEqual(p[key][0], 0)
