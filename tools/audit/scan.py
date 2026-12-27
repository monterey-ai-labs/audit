"""Screen the SEC ticker directory against one nightly Company Facts archive."""

import argparse
import json
import re
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path
from zipfile import ZipFile

FORMS = {"10-K", "10-Q", "20-F", "40-F", "6-K"}
# The total including minority interests takes precedence over parent equity.
EQUITY = (
    "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
    "Equity",
    "StockholdersEquity",
)
TEMPORARY = (
    "TemporaryEquityCarryingAmountIncludingPortionAttributableToNoncontrollingInterests",
    "TemporaryEquityCarryingAmountAttributableToParent",
    "RedeemableNoncontrollingInterestEquityCarryingAmount",
    "RedeemableNoncontrollingInterestEquityRedemptionValue",
    "RedeemableNoncontrollingInterestEquityCommonCarryingAmount",
    "RedeemableNoncontrollingInterestEquityPreferredCarryingAmount",
    "RedeemableNoncontrollingInterestEquityOtherFairValue",
)
INCOME = ("NetIncomeLoss", "ProfitLoss")
FLOW = (
    "NetCashProvidedByUsedInOperatingActivities",
    "CashFlowsFromUsedInOperatingActivities",
)


def issuers(directory, tickers=None):
    by_cik = {}
    rows = [row[:3] for row in directory["data"]]
    # The two SEC symbol files can update at different times. Keep both sets
    # of identifiers and never join a new CIK to an old filing by symbol.
    if tickers:
        rows.extend((t["cik_str"], t["title"], t["ticker"]) for t in tickers.values())
    for cik, name, ticker in rows:
        if not isinstance(cik, int) or not name or not ticker:
            continue
        row = by_cik.setdefault(cik, dict(cik=cik, company=name, tickers=[]))
        if ticker not in row["tickers"]:
            row["tickers"].append(ticker)
    return by_cik


def tolerance(*values):
    # Company Facts omits XBRL decimals. Infer a rounding unit only when
    # *all* inputs are multiples of it. The inline verifier uses actual decimals.
    unit = 1
    while any(values) and all(v % (unit * 10) == 0 for v in values):
        unit *= 10
    return len(values) * unit / 2


def conflicts(values):
    problems = []
    for key, label in (
        ("assets", "Total assets"),
        ("current", "Current assets"),
        ("cash", "Cash"),
        ("liabilities", "Liabilities"),
    ):
        if values.get(key, 0) < 0:
            problems.append(f"{label} below zero")
    for part, whole, label in (
        ("cash", "assets", "Cash exceeds assets"),
        ("current", "assets", "Current assets exceed assets"),
        ("currentLiabilities", "liabilities", "Current liabilities exceed liabilities"),
    ):
        if part in values and whole in values and values[part] > values[whole]:
            problems.append(label)
    if (
        "current" in values
        and "cash" in values
        and values["assets"] >= values["cash"] > values["current"]
    ):
        problems.append("Cash exceeds current assets")
    if "total" in values and values["total"] != values["assets"]:
        problems.append("Balance sheet totals disagree")
    return problems


def read_period(taxonomy, key):
    period, filed, accession, form, currency = key

    def series(*tags):
        # Keep conflicting duplicates ambiguous. A missing field is never zero.
        result = {}
        for tag in tags:
            values = defaultdict(set)
            for f in taxonomy.get(tag, {}).get("units", {}).get(currency, []):
                if (f["accn"], f["end"], f["form"], f["filed"]) != (
                    accession,
                    period,
                    form,
                    filed,
                ):
                    continue
                values[f.get("start")].add(f["val"])
            for start, found in values.items():
                value = next(iter(found))
                if len(found) != 1 or abs(value) > 2**53 - 1:
                    value = None
                result.setdefault(start, value)
        return result

    def instant(*tags):
        return series(*tags).get(None)

    assets = instant("Assets")
    if assets is None:
        return {}
    result = dict(
        period=period,
        filed=filed,
        accession=accession,
        form=form,
        currency=currency,
        assets=assets,
    )
    fields = {
        "total": instant("LiabilitiesAndStockholdersEquity", "EquityAndLiabilities"),
        "liabilities": instant("Liabilities"),
        "currentLiabilities": instant("LiabilitiesCurrent", "CurrentLiabilities"),
        "equity": instant(*EQUITY),
        "current": instant("AssetsCurrent", "CurrentAssets"),
        "cash": instant(
            "CashAndCashEquivalentsAtCarryingValue", "CashAndCashEquivalents", "Cash"
        ),
    }
    result.update({k: v for k, v in fields.items() if v is not None})
    income, flow = series(*INCOME), series(*FLOW)
    # Use the longest common period (normally year to date), never mix a
    # quarter's income with nine months of cash flows.
    for start in sorted(s for s in income.keys() & flow.keys() if s and s <= period):
        if income[start] is not None and flow[start] is not None:
            result.update(start=start, earnings=income[start], flow=flow[start])
            break

    flags = []
    problems = conflicts(result)
    if problems:
        result["conflicts"] = problems
        flags.append("totals")
        if instant("Cash") is not None and instant("Cash") != result.get("cash"):
            result["otherCash"] = instant("Cash")
    if "equity" in result and "liabilities" in result:
        diff = assets - result["liabilities"] - result["equity"]
        limit = tolerance(assets, result["liabilities"], result["equity"])
        if abs(diff) > limit:
            flags.append("gap")
            result.update(gap=diff, tolerance=limit)
            # A note may have the higher-priority equity tag but represent
            # just one component. Preserve the flag and expose both amounts.
            common = instant("StockholdersEquity")
            if common is not None and common + result["liabilities"] == assets:
                result["otherEquity"] = common
            # An exact amount match is a lead, not a verified explanation.
            for tag in TEMPORARY:
                if instant(tag) == diff:
                    result["match"] = tag
                    break
    if assets > 0 and result.get("earnings", 0) > 0 and -100 * result["flow"] > assets:
        flags.append("outflow")
    if flags:
        result["flags"] = flags
    comparable = any(k in result for k in ("cash", "current", "total", "flow")) or (
        "liabilities" in result
        and ("equity" in result or "currentLiabilities" in result)
    )
    if not flags and not comparable:
        result["missing"] = "No comparable totals"
    return result


def screen(facts, as_of):
    cutoff = (as_of - timedelta(days=365)).isoformat()
    last = as_of.isoformat()
    candidates = defaultdict(set)
    for standard in ("us-gaap", "ifrs-full"):
        units = facts.get(standard, {}).get("Assets", {}).get("units", {})
        for currency, rows in units.items():
            if not re.fullmatch("[A-Z]{3}", currency):
                continue
            for f in rows:
                if (
                    f["form"].removesuffix("/A") in FORMS
                    and not f.get("start")
                    and f["end"] <= f["filed"] <= last
                ):
                    candidates[(f["end"], f["filed"], f["accn"], f["form"])].add(
                        (standard, currency)
                    )
    if not candidates:
        return {"missing": "No eligible assets"}
    # A 6-K can contain interim results or just an announcement. Use its
    # financial statements only absent a recent annual or quarterly report.
    regular = [k for k in candidates if k[1] >= cutoff and not k[3].startswith("6-K")]
    key = max(regular or candidates)
    if key[1] < cutoff:
        return {"missing": "No recent filing"}
    standards = {s for s, _ in candidates[key]}
    if len(standards) != 1:
        return {"missing": "Ambiguous standard"}
    standard = standards.pop()

    # Some filings repeat the statements in a second currency. Choose a
    # complete column before looking at outcomes. Never convert or mix units.
    def coverage(row):
        fields = (
            "cash",
            "current",
            "total",
            "liabilities",
            "currentLiabilities",
            "equity",
            "flow",
        )
        return (
            bool(row) and "missing" not in row,
            sum(k in row for k in fields),
            row.get("currency") == "USD",
        )

    row = max(
        (
            read_period(facts[standard], (*key, unit))
            for _, unit in sorted(candidates[key])
        ),
        key=coverage,
    )
    if not row:
        return {"missing": "Ambiguous assets"}
    currency = row["currency"]
    if "outflow" in row.get("flags", []):
        for prior in sorted(candidates, reverse=True):
            if prior[3].removesuffix("/A") != key[3].removesuffix("/A"):
                continue
            if (standard, currency) not in candidates[prior] or prior[1] >= key[1]:
                continue
            if not year_apart(row["period"], prior[0]):
                continue
            old = read_period(facts[standard], (*prior, currency))
            if old.get("start") and year_apart(row["start"], old["start"]):
                row["prior"] = {
                    k: old[k]
                    for k in (
                        "start",
                        "period",
                        "accession",
                        "assets",
                        "earnings",
                        "flow",
                    )
                }
                if "outflow" in old.get("flags", []):
                    row["flags"].append("repeat")
                break
    return row


def year_apart(new, old):
    return 350 <= (date.fromisoformat(new) - date.fromisoformat(old)).days <= 380


def scan(directory, archive, as_of, tickers=None):
    companies = issuers(directory, tickers)
    # Read every entry, including filers absent from both ticker directories.
    # Only retain those extra filers if they have a comparable recent report.
    for row in companies.values():
        row["missing"] = "No SEC facts"
    with ZipFile(archive) as z:
        for filename in z.namelist():
            if not re.fullmatch(r"CIK[0-9]{10}\.json", filename):
                continue
            cik = int(filename[3:-5])
            record = json.loads(z.read(filename))
            if not record.get("facts"):
                continue
            if "cik" not in record:
                if cik in companies:
                    companies[cik]["missing"] = "Missing SEC identifier"
                continue
            if int(record["cik"]) != cik:
                raise ValueError(f"Unexpected issuer in {filename}")
            result = screen(record["facts"], as_of)
            if cik in companies:
                companies[cik].pop("missing", None)
                companies[cik].update(result)
            elif "missing" not in result:
                companies[cik] = dict(
                    cik=cik, company=record["entityName"], tickers=[], **result
                )
    return list(companies.values())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("tickers", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("as_of", type=date.fromisoformat)
    parser.add_argument("--output", type=Path, default=Path("scan.json"))
    args = parser.parse_args()
    rows = scan(
        json.loads(args.directory.read_text()),
        args.archive,
        args.as_of,
        json.loads(args.tickers.read_text()),
    )
    for label, with_symbols in (("SEC tickers", True), ("Other filers", False)):
        group = [r for r in rows if bool(r["tickers"]) == with_symbols]
        print(
            label, len(group), "issuers,", sum("flags" in r for r in group), "flagged"
        )
        print(Counter(r["missing"] for r in group if "missing" in r))
        print(Counter(flag for r in group for flag in r.get("flags", [])))
    with args.output.open("w", encoding="utf-8") as out:
        out.write('{"asOf":"' + args.as_of.isoformat() + '","companies":[\n')
        out.write(
            ",\n".join(
                json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows
            )
        )
        out.write("\n]}\n")
