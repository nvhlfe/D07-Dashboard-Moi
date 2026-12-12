// ─────────────────────────────────────────────────────────────
// cases.js — Sales Report kieu NHAT KY TUNG HO SO (Dashboard D07 Moi).
// Logic THUAN (khong React / DOM / localStorage) de test bang node duoc.
//
// Nguon: snapshot Daily Sales moi nhat cua thang (proposalRows ∪ pendingRows
// ∪ pipelineRows, khoa theo so HSYC proposalNum).
//
// CO CHE CAP NHAT (Lan chot 08/11/2026 — THAY THE lop dieu chinh tay truoc
// day): muon cap nhat trang thai/IP ho so thi DAY FILE MOI (file Daily Sales
// day du, hoac file Proposal rieng) o tab Nap du lieu — nhu Sales Report ban
// cu. Khong con chinh tay tung ho so. (diffCases van giu trong lib nhung
// panel "Thay doi so voi ban truoc" da bi GO khoi Sales Report o dot lam
// lai theo mau D03 — Lan chot bo.)
// groupValue: gia tri trung bay cua ho so cho thanh xep chong (Bang Vang).
//
// KHOA HO SO: ho so Phat hanh (IF) / Pending (PS) lay theo SO POLICY
// (policyNum) — xem caseKey. Viec doi chieu giua 2 ban (diffCases) cung khop
// theo policyNum truoc, proposalNum sau.
//
// Trang thai (ma noi bo) — truong effective* = base* (khong con ghi de):
//   'IF'       = Phat hanh
//   'PS'       = Pending
//   'PIPELINE' = Chua len phi
//   'OTHER'    = Khac (PO/DC/WD/CF...)
// Don vi tien: trieu dong (nhu du lieu Daily).
// ─────────────────────────────────────────────────────────────

const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const str = (v) => (v === null || v === undefined ? '' : String(v))

export const STATUS_CODES = ['IF', 'PS', 'PIPELINE', 'OTHER']
export const STATUS_LABELS = {
  IF: 'Phát hành',
  PS: 'Pending',
  PIPELINE: 'Chưa lên phí',
  OTHER: 'Khác',
}

function daysBetween(isoFrom, isoTo) {
  if (!isoFrom || !isoTo) return null
  const a = new Date(`${isoFrom}T00:00:00`)
  const b = new Date(`${isoTo}T00:00:00`)
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null
  return Math.round((b - a) / 86400000)
}

export function ageBucketOf(ageDays) {
  if (ageDays === null || ageDays === undefined || !Number.isFinite(ageDays)) return null
  if (ageDays <= 3) return '0–3'
  if (ageDays <= 7) return '4–7'
  if (ageDays <= 14) return '8–14'
  return '>14'
}

/**
 * Khoa dinh danh ho so: ho so Phat hanh (IF) hoac Pending (PS) ma co so
 * Policy thi khoa theo PolicyNumber ('PN:...'); con lai theo so HSYC
 * ('HS:...'). Lan chot: HS phat hanh/Pending lay theo so PolicyNumber.
 */
export function caseKey(c) {
  const pn = str(c?.policyNum).trim()
  if (pn && (c.baseStatus === 'IF' || c.baseStatus === 'PS')) return `PN:${pn}`
  return `HS:${str(c?.proposalNum)}`
}

/**
 * Gia tri "trung bay" cua 1 ho so — dung cho THANH XEP CHONG (Bang Vang o
 * man Doi Ngu + thanh toan GA o Sales Report). Nhat quan voi cardValue cua
 * Sales Report (gia tri chinh tren the ho so):
 *   IF       -> effectiveIpNet (IP phat hanh rong)
 *   PS       -> APE neu co (tu sheet Pending), khong thi IP Sub
 *   PIPELINE -> APE neu co (tu sheet Pipeline), khong thi IP Sub
 *   OTHER    -> 0 (khong tinh vao thanh)
 */
export function groupValue(c) {
  if (!c) return 0
  const st = c.effectiveStatus || c.baseStatus
  const ape = num(c.ape)
  if (st === 'IF') return num(c.effectiveIpNet)
  if (st === 'PS' || st === 'PIPELINE') return ape > 0 ? ape : num(c.ipSub)
  return 0
}

/**
 * Cac PHAN cua ho so theo tung TVV (ho so chung 2 TVV chia phi: moi TVV
 * 1 share). Case cu / tu dung khong co shares thi coi nhu 1 phan duy nhat
 * mang toan bo so tien cua case.
 */
export function caseShares(c) {
  if (c && Array.isArray(c.shares) && c.shares.length) return c.shares
  if (!c) return []
  return [{
    msdl: str(c.msdl), agName: c.agName || '', unit: c.unit || '',
    ipSub: num(c.ipSub), ipNet: num(c.ipNet),
    apeSub: num(c.apeSub), apeNet: num(c.apeNet), ape: num(c.ape), caseSub: 1,
  }]
}

/**
 * Gia tri trung bay cua RIENG phan 1 TVV trong ho so (shareValue) —
 * tong cac shareValue cua moi TVV = groupValue(c) (tong ho so):
 *   IF       -> ipNet cua phan do
 *   PS       -> APE toan ho so chia theo ty le apeSub tung phan
 *               (khong co apeSub thi theo ape cua phan, khong nua thi
 *               chia deu); khong co APE thi ipSub cua phan
 *   PIPELINE -> ape cua phan do (khong thi ipSub cua phan)
 *   OTHER    -> 0
 */
export function shareValue(c, s) {
  if (!c || !s) return 0
  const st = c.effectiveStatus || c.baseStatus
  if (st === 'IF') return num(s.ipNet)
  if (st === 'PS') {
    const ape = num(c.ape)
    if (ape > 0) {
      const shares = caseShares(c)
      const totApeSub = shares.reduce((t, x) => t + num(x.apeSub), 0)
      if (totApeSub > 0) return ape * num(s.apeSub) / totApeSub
      const totShareApe = shares.reduce((t, x) => t + num(x.ape), 0)
      if (totShareApe > 0) return ape * num(s.ape) / totShareApe
      return ape / Math.max(1, shares.length)
    }
    return num(s.ipSub)
  }
  if (st === 'PIPELINE') return num(s.ape) > 0 ? num(s.ape) : num(s.ipSub)
  return 0
}

/**
 * Gop snapshot thanh danh sach HO SO (key = proposalNum).
 * snapshot: { id: 'yyyy-mm-dd', data } (doc daily_sales_tvv) — hoac raw data
 * kem truong snapshotDate.
 * Ho so khong co so HSYC (proposalNum rong) bi bo qua (khong khoa duoc).
 *
 * HO SO CHUNG 2 TVV CHIA PHI (Lan phan anh 12/12/2026, ca 212499162):
 * file Daily ghi ho so chung thanh 2 dong, moi dong 1 TVV voi caseSub
 * 0,5 + 0,5 va tien moi dong = 1/2 ho so (cong 2 dong = dung APE toan
 * ho so o sheet Pending — kiem chung T12/2026: 9 ho so Proposal + 4 ho
 * so Pipeline nhu vay, cung mau o file 25.10/8.11/11.10). Ban cu chi
 * lay dong dau tien -> mat TVV thu hai va mat 1/2 tien. Nay:
 *   - Tong so ho so van dem DUY NHAT (1 ho so chung = 1 case).
 *   - Tien tren case = CONG DU cac dong (khop Trang Chu chuan B).
 *   - c.shares = phan cua tung TVV de moi man theo TVV ghi nhan ca hai
 *     nguoi voi dung phan tien cua minh (shareValue).
 * Dong trung Y HET cung 1 TVV ma caseSub >= 1 (loi ghi lap nguyen ho so)
 * van chi tinh 1 lan; cung TVV ma caseSub < 1 la TVV giu ca 2 phan thi
 * cong don binh thuong.
 */
export function buildCases(snapshot) {
  const data = (snapshot && snapshot.data) || snapshot || {}
  const asOf = (snapshot && (snapshot.id || snapshot.date)) || data.snapshotDate || null
  const map = new Map()
  const ensure = (proposalNum) => {
    const key = str(proposalNum)
    if (!key) return null
    if (!map.has(key)) {
      map.set(key, {
        proposalNum: key, msdl: '', agName: '', unit: '',
        proposalDate: null, firstIssuedDate: null,
        status: '', statusFull: '', product: '', policyNum: '',
        baseStatus: 'OTHER', ipSub: 0, ipNet: 0, ape: 0, apeSub: 0, apeNet: 0,
        shares: [], shared: false,
        pendingReasons: [], reasonDetails: [],
        description: '', classify: '', poName: '',
        inPipeline: false, inPendingSheet: false, inProposal: false,
        ageDays: null, ageBucket: null,
        adjustment: null, adjusted: false, adjustmentStale: false,
        adjNote: '', effectiveStatus: 'OTHER', effectiveIpNet: 0,
        _seenRows: new Set(), _pendingApe: 0,
      })
    }
    return map.get(key)
  }
  const fillIdentity = (c, r) => {
    if (!c.msdl && r.msdl) c.msdl = str(r.msdl)
    if (!c.agName && r.agName) c.agName = r.agName
    if (!c.unit && r.unit) c.unit = r.unit
    if (!c.product && r.product) c.product = r.product
    if (!c.proposalDate && r.proposalDate) c.proposalDate = r.proposalDate
  }
  // Cong 1 dong vao phan (share) cua TVV ghi tren dong do; cung TVV nhieu
  // dong thi gop vao 1 share.
  const addShare = (c, r, money) => {
    const msdl = str(r.msdl)
    let s = c.shares.find((x) => x.msdl === msdl)
    if (!s) {
      s = {
        msdl, agName: r.agName || '', unit: r.unit || '',
        ipSub: 0, ipNet: 0, apeSub: 0, apeNet: 0, ape: 0, caseSub: 0,
      }
      c.shares.push(s)
    }
    if (!s.agName && r.agName) s.agName = r.agName
    if (!s.unit && r.unit) s.unit = r.unit
    s.ipSub += num(money.ipSub)
    s.ipNet += num(money.ipNet)
    s.apeSub += num(money.apeSub)
    s.apeNet += num(money.apeNet)
    s.ape += num(money.ape)
    s.caseSub += num(money.caseSub)
    return s
  }

  // 1) Proposal — nguon trang thai chinh. Ho so chung 2 TVV co 2 dong
  // chia phi: cong du tien ca 2 dong, ghi share cho tung TVV (xem tren).
  for (const p of data.proposalRows || []) {
    const c = ensure(p.proposalNum)
    if (!c) continue
    const sig = [str(p.msdl), p.status || '', num(p.ipSub), num(p.ipNet),
      num(p.apeSub), num(p.apeNet), num(p.caseSub)].join('|')
    if (num(p.caseSub) >= 1 && c._seenRows.has(sig)) continue // dong ghi lap nguyen ho so
    c._seenRows.add(sig)
    const first = !c.inProposal
    c.inProposal = true
    fillIdentity(c, p)
    if (first) {
      c.status = p.status || ''
      c.statusFull = p.statusFull || ''
      c.baseStatus = p.statusGroup === 'IF' ? 'IF' : p.statusGroup === 'PS' ? 'PS' : 'OTHER'
    }
    if (!c.policyNum && p.policyNum) c.policyNum = p.policyNum
    if (!c.firstIssuedDate && p.firstIssuedDate) c.firstIssuedDate = p.firstIssuedDate
    c.ipSub += num(p.ipSub)
    c.ipNet += num(p.ipNet)
    c.apeSub += num(p.apeSub)
    c.apeNet += num(p.apeNet)
    addShare(c, p, p)
  }

  // 2) Sheet Pending — bo sung ly do cho + ho so chi co o sheet nay = PS.
  // APE tren sheet Pending la APE TOAN HO SO (khong phai phan chia) nen
  // lay gia tri lon nhat lam c.ape, khong cong don theo dong.
  for (const r of data.pendingRows || []) {
    const c = ensure(r.proposalNum)
    if (!c) continue
    c.inPendingSheet = true
    if (!c.policyNum && r.policyNum) c.policyNum = r.policyNum
    fillIdentity(c, r)
    if (!c.inProposal) {
      c.baseStatus = 'PS'
      c.status = 'PS'
      // Ho so chi co o Pending: share theo dong Pending (ape = phan ghi
      // tren dong do); ipSub tham chieu chot o buoc 4 = APE toan ho so.
      addShare(c, r, { ipSub: num(r.ape), ape: num(r.ape), caseSub: 1 })
    }
    if ((r.requirements || []).length) {
      c.reasonDetails = r.requirements
      c.pendingReasons = r.requirements.map((x) => x.name)
    }
    if (num(r.ape) > c._pendingApe) c._pendingApe = num(r.ape)
    if (r.description) c.description = r.description
    if (r.classify) c.classify = r.classify
    if (r.poName) c.poName = r.poName
  }

  // 3) Sheet Pipeline — chua len phi (ho so chi co o day = PIPELINE).
  // Ho so chung o Pipeline cung ghi 2 dong chia phi (moi dong ape = phan
  // cua TVV do, vd 212499162: 8 + 8) nen c.ape = tong cac phan.
  for (const r of data.pipelineRows || []) {
    const c = ensure(r.proposalNum)
    if (!c) continue
    c.inPipeline = true
    if (!c.policyNum && r.policyNum) c.policyNum = r.policyNum
    fillIdentity(c, r)
    if (!c.inProposal && !c.inPendingSheet) {
      c.baseStatus = 'PIPELINE'
      c.status = 'Pipeline'
      const sig = ['PIPE', str(r.msdl), num(r.ape), r.proposalDate || ''].join('|')
      if (!c._seenRows.has(sig)) {
        c._seenRows.add(sig)
        addShare(c, r, { ape: num(r.ape), caseSub: 1 })
      }
    }
    if (!c.description && r.description) c.description = r.description
    if (!c.classify && r.classify) c.classify = r.classify
    if (!c.poName && r.poName) c.poName = r.poName
  }

  // 4) Chot APE toan ho so + tuoi ho so. Khong con lop dieu chinh tay:
  // effective* = base*, adjustment/adjusted/adjustmentStale/adjNote giu
  // co dinh de cac noi dang dung cac truong nay khong vo.
  const out = []
  for (const c of map.values()) {
    if (c.inPendingSheet && c._pendingApe > 0) {
      c.ape = c._pendingApe
      if (!c.inProposal) c.ipSub = c._pendingApe
    } else if (!c.inProposal && !c.inPendingSheet && c.inPipeline) {
      c.ape = c.shares.reduce((t, s) => t + num(s.ape), 0)
    }
    if (!c.shares.length) {
      c.shares = [{
        msdl: c.msdl, agName: c.agName, unit: c.unit,
        ipSub: c.ipSub, ipNet: c.ipNet, apeSub: c.apeSub, apeNet: c.apeNet,
        ape: c.ape, caseSub: 1,
      }]
    }
    // Ho so chi co o Pending/Pipeline khong co caseSub trong file: chia
    // deu 1 ho so cho cac TVV dung ten (Proposal thi lay caseSub that).
    if (!c.inProposal && c.shares.length) {
      for (const s of c.shares) s.caseSub = 1 / c.shares.length
    }
    c.shared = c.shares.length > 1
    delete c._seenRows
    delete c._pendingApe
    c.ageDays = daysBetween(c.proposalDate, asOf)
    c.ageBucket = ageBucketOf(c.ageDays)
    c.adjustment = null
    c.adjusted = false
    c.adjustmentStale = false
    c.adjNote = ''
    c.effectiveStatus = c.baseStatus
    c.effectiveIpNet = c.ipNet
    out.push(c)
  }
  // Sap xep mac dinh: ngay nop moi nhat truoc, cung ngay thi theo so HSYC
  out.sort((a, b) => String(b.proposalDate || '').localeCompare(String(a.proposalDate || '')) || a.proposalNum.localeCompare(b.proposalNum))
  return out
}

/**
 * Doi chieu 2 ban ho so (snapshot truoc -> snapshot moi) de bao thay doi.
 * Khop ho so theo POLICY NUMBER truoc (ho so IF/PS co PolicyNum), roi moi
 * den proposalNum (so HSYC). Tra:
 *   added:         ho so chi co o ban MOI
 *   removed:       ho so chi co o ban CU (khong con trong ban moi)
 *   becameIssued:  truoc chua phai IF -> sau la IF
 *   becamePending: truoc chua phai PS -> sau la PS
 *   statusChanged: [{ c, from, to }] doi trang thai con lai (khong tinh 2 nhom tren)
 *   unchanged:     so ho so khop nhau va giu nguyen trang thai (baseStatus)
 */
export function diffCases(prevCases, nextCases) {
  const prev = prevCases || []
  const next = nextCases || []
  const byPolicy = new Map()
  const byProposal = new Map()
  for (const c of next) {
    const pn = str(c.policyNum).trim()
    if (pn && !byPolicy.has(pn)) byPolicy.set(pn, c)
    const hs = str(c.proposalNum)
    if (hs && !byProposal.has(hs)) byProposal.set(hs, c)
  }
  const matched = new Set()
  const added = []
  const removed = []
  const becameIssued = []
  const becamePending = []
  const statusChanged = []
  let unchanged = 0
  for (const p of prev) {
    const pn = str(p.policyNum).trim()
    let n = pn ? byPolicy.get(pn) : undefined
    if (!n) n = byProposal.get(str(p.proposalNum))
    if (!n || matched.has(n)) { removed.push(p); continue }
    matched.add(n)
    const from = p.baseStatus
    const to = n.baseStatus
    if (from === to) unchanged += 1
    else if (to === 'IF') becameIssued.push(n)
    else if (to === 'PS') becamePending.push(n)
    else statusChanged.push({ c: n, from, to })
  }
  for (const n of next) if (!matched.has(n)) added.push(n)
  return { added, removed, becameIssued, becamePending, statusChanged, unchanged }
}

/**
 * Nhat ky 1 ngay: nop hom do / phat hanh hom do / trong so nop hom do dang pending.
 * "Nop" o day = ho so tren sheet Proposal (da len phi IF/PS + nhom khac) — cung
 * tap dong Proposal voi heatmap "Nhip nop theo ngay" o man Hinh Hom Nay (heatmap
 * nay tong APE Sub cua cac dong nay) de 2 man hinh khong lech nhau. Ho so chi co
 * o sheet Pipeline (chua len phi) nop trong ngay duoc tach rieng o
 * submittedPipeline de UI hien bo sung.
 * (Doi chieu file 25.10: ngay 25/10 co 4 Proposal + 4 Pipeline nop moi.)
 */
export function journalForDay(cases, yyyyMmDd) {
  const list = cases || []
  const submitted = list.filter((c) => c.inProposal && c.proposalDate === yyyyMmDd)
  const submittedPipeline = list.filter((c) => !c.inProposal && c.inPipeline && c.proposalDate === yyyyMmDd)
  const issued = list.filter((c) => c.firstIssuedDate === yyyyMmDd && num(c.effectiveIpNet) > 0)
  const submittedPending = submitted.filter((c) => c.effectiveStatus === 'PS')
  return { submitted, submittedPipeline, issued, submittedPending }
}

/** Tong hop theo trang thai HIEU LUC + danh sach pending sap xep cu nhat truoc. */
export function summarizeCases(cases) {
  const byStatus = {}
  for (const code of STATUS_CODES) byStatus[code] = { n: 0, ipNet: 0, ipSub: 0 }
  const list = cases || []
  for (const c of list) {
    const b = byStatus[c.effectiveStatus] || byStatus.OTHER
    b.n += 1
    b.ipNet += num(c.effectiveIpNet)
    b.ipSub += num(c.ipSub)
  }
  const pending = list
    .filter((c) => c.effectiveStatus === 'PS')
    .slice()
    .sort((a, b) => (b.ageDays ?? -1) - (a.ageDays ?? -1) || String(a.proposalDate || '').localeCompare(String(b.proposalDate || '')))
  return { total: list.length, byStatus, pending }
}
