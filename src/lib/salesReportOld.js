// ─────────────────────────────────────────────────────────────
// salesReportOld.js — Doc Sales Report BAN CU (collection Firestore
// `reports/{yyyy-m}`, thang KHONG pad 0: "2026-12", "2027-1"; key cu
// `reports/{m}` chi de fallback doc) va chuyen ve dung cau truc case
// ma SalesReport.jsx dang dung (cases.js buildCases).
// CHI-DOC: lib nay thuan, khong ghi gi len Firestore. Quet prudaily +
// ban cu van la noi ghi duy nhat vao reports.
//
// Shape doc ban cu (doc tu d07-manmark-fix: lib/db.js useReportsDoc /
// saveReportPerson + lib/salesReportLogic.js):
//   { data: { [_id]: person }, updatedAt, updatedBy }
//   person = { _id, _order, group (Unit), msdl, name,
//              daily: { [ngay]: { cases: [item] } } }
//   item   = { fee (VND dong), status: 'issued'|'paid'|'none',
//              note (so HSYC/Proposal), policyNum, product? }
//   data doi khi la MANG person (du lieu rat cu, ban cu tu migrate
//   sang map khi doc) — lib nay nhan ca hai dang.
// Anh xa trang thai:
//   issued (PH, da phat hanh)   -> 'IF'
//   paid   (CP, co phi/HD cho PH) -> 'PS' (nhan "Pending")
//   none   (CF, chua phi)       -> 'PIPELINE' (nhan "Chua len phi")
//   trang thai la               -> 'OTHER'
// Phi: ban cu luu DONG -> chia 1.000.000 ra trieu cho khop hien thi
// ban moi. Ho so chia 2 TVV: cung so HSYC (note) xuat hien o 2 nguoi
// voi phi tung phan -> gop thanh 1 case, shares[] tung TVV, tong phi
// = cong cac phan (giong ho so chung trong buildCases). Ho so khong
// co so HSYC (note rong): moi dong la 1 case rieng.
// ─────────────────────────────────────────────────────────────
import { ageBucketOf } from './cases.js'

const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const str = (v) => (v === null || v === undefined ? '' : String(v))

/** Id doc reports cua thang: key chuan co nam truoc, key cu fallback sau. */
export function reportsDocIds(year, month) {
  return [`${year}-${month}`, `${month}`]
}

const STATUS_MAP = {
  issued: { code: 'IF', raw: 'PH' },
  paid: { code: 'PS', raw: 'CP' },
  none: { code: 'PIPELINE', raw: 'CF' },
}
// Uu tien khi cac phan cua cung 1 ho so lech trang thai nhau:
// da phat hanh > co phi cho PH > chua phi > khac.
const STATUS_RANK = { IF: 3, PS: 2, PIPELINE: 1, OTHER: 0 }

function daysBetween(isoFrom, isoTo) {
  if (!isoFrom || !isoTo) return null
  const a = new Date(`${isoFrom}T00:00:00`)
  const b = new Date(`${isoTo}T00:00:00`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  return Math.round((b - a) / 86400000)
}

function personList(rawData) {
  if (Array.isArray(rawData)) return rawData.filter(Boolean)
  if (rawData && typeof rawData === 'object') {
    return Object.entries(rawData)
      .filter(([, p]) => p && typeof p === 'object')
      .map(([id, p]) => ({ ...p, _id: p._id || id }))
      .sort((a, b) => (a._order ?? 0) - (b._order ?? 0))
  }
  return []
}

/**
 * Chuyen doc reports/{yyyy-m} thanh { cases, totals, updatedAt, updatedBy }.
 * cases: cung shape buildCases (cases.js) + sourceOld=true, feeTr = tong
 * phi ho so (trieu). totals de doi chieu voi so tho trong doc:
 *   rows = tong so dong ho so theo nguoi (ke ca phan chia),
 *   uniqueCases = ho so duy nhat sau gop theo so HSYC,
 *   cpRows/cfRows = so DONG cho CP/CF (moc bao cao quet prudaily),
 *   totalFeeVnd/totalFeeTr, issuedCases/issuedFeeTr...
 * asOf (yyyy-mm-dd) de tinh tuoi ho so cho; mac dinh lay ngay cua
 * updatedAt, khong co thi hom nay.
 */
export function mapReportsDoc(doc, { year, month, asOf } = {}) {
  const persons = personList(doc?.data)
  const updatedAt = doc?.updatedAt || null
  const asOfDate = asOf
    || (updatedAt ? String(updatedAt).slice(0, 10) : null)
    || new Date().toISOString().slice(0, 10)
  const p2 = (n) => String(n).padStart(2, '0')

  const totals = {
    persons: persons.length, rows: 0, uniqueCases: 0,
    totalFeeVnd: 0, totalFeeTr: 0,
    issuedRows: 0, cpRows: 0, cfRows: 0, waitingRows: 0,
    issuedCases: 0, cpCases: 0, cfCases: 0, issuedFeeTr: 0,
  }
  const map = new Map()
  let noNoteSeq = 0

  for (const person of persons) {
    const msdl = str(person.msdl).trim()
    const agName = str(person.name)
    const unit = str(person.group)
    const daily = person.daily || {}
    for (const dStr of Object.keys(daily)) {
      const day = parseInt(dStr, 10)
      const items = (daily[dStr] && daily[dStr].cases) || []
      for (const item of items) {
        if (!item || typeof item !== 'object') continue
        const feeVnd = num(item.fee)
        const feeTr = feeVnd / 1000000
        const mapped = STATUS_MAP[str(item.status).trim()] || { code: 'OTHER', raw: str(item.status) }
        totals.rows += 1
        totals.totalFeeVnd += feeVnd
        if (mapped.code === 'IF') totals.issuedRows += 1
        else if (mapped.code === 'PS') totals.cpRows += 1
        else if (mapped.code === 'PIPELINE') totals.cfRows += 1

        const note = str(item.note).trim()
        const key = note ? `HS:${note}` : `NONOTE:${noNoteSeq++}`
        let c = map.get(key)
        if (!c) {
          c = {
            proposalNum: note, msdl: '', agName: '', unit: '',
            proposalDate: (day >= 1 && day <= 31 && year && month)
              ? `${year}-${p2(month)}-${p2(day)}` : null,
            firstIssuedDate: null,
            status: mapped.raw, statusFull: '', product: '', policyNum: '',
            baseStatus: mapped.code, ipSub: 0, ipNet: 0, ape: 0, apeSub: 0, apeNet: 0,
            shares: [], shared: false,
            pendingReasons: [], reasonDetails: [],
            description: '', classify: '', poName: '',
            inPipeline: false, inPendingSheet: false, inProposal: true,
            ageDays: null, ageBucket: null,
            adjustment: null, adjusted: false, adjustmentStale: false,
            adjNote: '', effectiveStatus: mapped.code, effectiveIpNet: 0,
            sourceOld: true, feeTr: 0,
          }
          map.set(key, c)
        }
        // Trang thai case = trang thai tien nhat trong cac phan.
        if (STATUS_RANK[mapped.code] > STATUS_RANK[c.baseStatus]) {
          c.baseStatus = mapped.code
          c.effectiveStatus = mapped.code
          c.status = mapped.raw
        }
        if (!c.policyNum && item.policyNum) c.policyNum = str(item.policyNum)
        if (!c.product && item.product) c.product = str(item.product)
        if (!c.msdl && msdl) { c.msdl = msdl; c.agName = agName; c.unit = unit }

        let s = c.shares.find((x) => x.msdl === msdl)
        if (!s) {
          s = {
            msdl, agName, unit,
            ipSub: 0, ipNet: 0, apeSub: 0, apeNet: 0, ape: 0, caseSub: 0,
          }
          c.shares.push(s)
        }
        if (!s.agName && agName) s.agName = agName
        if (!s.unit && unit) s.unit = unit
        // Phi ban cu la 1 con so duy nhat: dat vao ca ipSub/ipNet/ape
        // de groupValue/shareValue/cardValue cua UI ra dung tong phi
        // o moi trang thai (nhan tien UI doi thanh "Phi" khi sourceOld).
        s.ipSub += feeTr; s.ipNet += feeTr; s.apeSub += feeTr
        s.apeNet += feeTr; s.ape += feeTr
        c.ipSub += feeTr; c.ipNet += feeTr; c.apeSub += feeTr
        c.apeNet += feeTr; c.ape += feeTr; c.feeTr += feeTr
      }
    }
  }

  const cases = [...map.values()]
  for (const c of cases) {
    c.effectiveIpNet = c.ipNet
    c.inPendingSheet = c.baseStatus === 'PS'
    c.inPipeline = c.baseStatus === 'PIPELINE'
    c.shared = c.shares.length > 1
    for (const s of c.shares) {
      s.caseSub = c.feeTr > 0 ? s.ape / c.feeTr : 1 / Math.max(1, c.shares.length)
    }
    c.ageDays = daysBetween(c.proposalDate, asOfDate)
    c.ageBucket = ageBucketOf(c.ageDays)
    if (c.baseStatus === 'IF') { totals.issuedCases += 1; totals.issuedFeeTr += c.feeTr }
    else if (c.baseStatus === 'PS') totals.cpCases += 1
    else if (c.baseStatus === 'PIPELINE') totals.cfCases += 1
  }
  cases.sort((a, b) => String(b.proposalDate || '').localeCompare(String(a.proposalDate || ''))
    || a.proposalNum.localeCompare(b.proposalNum))
  totals.uniqueCases = cases.length
  totals.waitingRows = totals.cpRows + totals.cfRows
  totals.totalFeeTr = totals.totalFeeVnd / 1000000

  return { cases, totals, updatedAt, updatedBy: doc?.updatedBy || null }
}
