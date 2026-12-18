// Test lib/salesReportOld.js + lib/dailyTop.js (dot lien ket 2 dashboard
// 18/12/2026): map doc reports/{yyyy-m} cua ban cu -> cases cua ban moi.
// Fixture dung dung shape doc tu code ban cu (lib/db.js + salesReportLogic.js):
//   { data: { [_id]: { _id, _order, group, msdl, name,
//       daily: { [ngay]: { cases: [{ fee (dong), status, note, policyNum }] } } } },
//     updatedAt, updatedBy }
// Doc reports that tren may khong doc duoc bang REST khong xac thuc
// (403 — Rules chi cho user da dang nhap) nen doi chieu bang fixture nay
// + tong tho tu chinh fixture. Chay: node scripts/test-salesreport-old.mjs
import assert from 'node:assert'
import { readFileSync } from 'node:fs'
import { mapReportsDoc, reportsDocIds } from '../src/lib/salesReportOld.js'
import { buildDailyTopSnapshot, dailyTopMonthKey } from '../src/lib/dailyTop.js'
import { caseShares, groupValue, shareValue, summarizeCases } from '../src/lib/cases.js'
import { maskSensitive } from '../src/lib/analyze.js'

const ok = (cond, msg) => { assert.ok(cond, msg); console.log('ok -', msg) }
const near = (a, b) => Math.abs(a - b) < 1e-9

// ── 1) Id doc reports: thang khong pad 0 + fallback key cu ──
assert.deepStrictEqual(reportsDocIds(2026, 12), ['2026-12', '12'])
assert.deepStrictEqual(reportsDocIds(2027, 1), ['2027-1', '1'])
ok(true, 'reportsDocIds: yyyy-m khong pad 0 + fallback m')

// ── 2) Fixture thang 12/2026 ──
// Huy + Oanh chia ho so 212499162 (CP, moi nguoi 8tr); Trang 1 PH 100tr
// + 1 CF 0; Nam 1 CP 12,097tr + 1 dong khong so HSYC CF 5tr.
const doc = {
  updatedAt: '2026-12-18T05:39:00.000Z',
  updatedBy: 'admin@d07.com',
  data: {
    p_huy: {
      _id: 'p_huy', _order: 1, group: 'PKA', msdl: '60351587', name: 'NGUYỄN ĐÌNH HUY',
      daily: { 11: { cases: [{ fee: 8000000, status: 'paid', note: '212499162', policyNum: '76420001' }] } },
    },
    p_oanh: {
      _id: 'p_oanh', _order: 2, group: 'GB4', msdl: '60732652', name: 'NGUYỄN THỊ HOÀNG OANH',
      daily: { 11: { cases: [{ fee: 8000000, status: 'paid', note: '212499162', policyNum: '76420001' }] } },
    },
    p_trang: {
      _id: 'p_trang', _order: 0, group: 'TUQ', msdl: '60556971', name: 'PHẠM THỊ MỸ TRANG',
      daily: {
        2: { cases: [{ fee: 100000000, status: 'issued', note: '212495001', policyNum: '76419001' }] },
        17: { cases: [{ fee: 0, status: 'none', note: '212499900', policyNum: '' }] },
      },
    },
    p_nam: {
      _id: 'p_nam', _order: 3, group: 'GB4', msdl: '60514174', name: 'NGUYỄN DUY NAM',
      daily: {
        5: { cases: [{ fee: 12097000, status: 'paid', note: '212495323', policyNum: '' }] },
        6: { cases: [{ fee: 5000000, status: 'none', note: '', policyNum: '' }] },
      },
    },
  },
}
const { cases, totals, updatedAt } = mapReportsDoc(doc, { year: 2026, month: 12 })
ok(updatedAt === doc.updatedAt, 'mapReportsDoc giu updatedAt cua doc')
ok(totals.persons === 4 && totals.rows === 6, `tong tho: 4 nguoi, 6 dong (nhan ${totals.persons}/${totals.rows})`)
ok(totals.uniqueCases === 5 && cases.length === 5, 'ho so duy nhat = 5 (212499162 gop 2 dong thanh 1)')
ok(totals.totalFeeVnd === 133097000 && near(totals.totalFeeTr, 133.097), 'tong phi 133.097.000d = 133,097tr (dong -> trieu)')
ok(totals.cpRows === 3 && totals.cfRows === 2 && totals.waitingRows === 5, 'cho theo DONG: 3 CP + 2 CF = 5')
ok(totals.issuedCases === 1 && near(totals.issuedFeeTr, 100), 'phat hanh: 1 ho so, 100tr')
ok(totals.cpCases === 2 && totals.cfCases === 2, 'theo ho so duy nhat: 2 CP + 2 CF')

const shared = cases.find((c) => c.proposalNum === '212499162')
ok(!!shared && shared.shared && shared.shares.length === 2, '212499162: 1 case, 2 shares (Huy + Oanh)')
ok(near(shared.feeTr, 16), '212499162 tong phi 16tr = 8 + 8')
ok(shared.effectiveStatus === 'PS' && shared.status === 'CP', 'paid -> PS (CP)')
ok(shared.policyNum === '76420001' && shared.proposalDate === '2026-12-11', 'giu so HD + ngay nop tu daily key')
ok(shared.ageDays === 7, `tuoi ho so tinh den updatedAt 18/12: 7 ngay (nhan ${shared.ageDays})`)
const shareSum = caseShares(shared).reduce((t, s) => t + shareValue(shared, s), 0)
ok(near(shareSum, groupValue(shared)) && near(groupValue(shared), 16), 'shareValue cong lai = groupValue = tong phi ho so')
ok(caseShares(shared).every((s) => near(s.ape, 8)), 'moi share dung phan phi 8tr cua tung TVV')

const issued = cases.find((c) => c.proposalNum === '212495001')
ok(issued.effectiveStatus === 'IF' && issued.status === 'PH' && near(groupValue(issued), 100), 'issued -> IF (PH), gia tri 100tr')
const cf = cases.find((c) => c.proposalNum === '212499900')
ok(cf.effectiveStatus === 'PIPELINE' && cf.status === 'CF' && near(cf.feeTr, 0), 'none -> PIPELINE (CF), phi 0')
const noNote = cases.find((c) => c.proposalNum === '')
ok(!!noNote && near(noNote.feeTr, 5) && noNote.shares.length === 1, 'dong khong so HSYC van la 1 case rieng, phi 5tr')

const summary = summarizeCases(cases)
ok(summary.total === 5 && summary.byStatus.IF.n === 1 && summary.byStatus.PS.n === 2
  && summary.byStatus.PIPELINE.n === 2, 'summarizeCases doc duoc cases tu reports (1 PH / 2 CP / 2 CF)')

// ── 3) Che so: tai khoan thuong chi thay 2 so cuoi, Admin thay du ──
ok(maskSensitive(shared.proposalNum, false).endsWith('62')
  && !maskSensitive(shared.proposalNum, false).includes('2124991'), 'che HSYC con 2 so cuoi cho tai khoan thuong')
ok(maskSensitive(shared.policyNum, false).endsWith('01')
  && maskSensitive(shared.policyNum, true) === '76420001', 'che so HD con 2 so cuoi; Admin thay day du')

// ── 4) data dang MANG (du lieu rat cu) + doc rong ──
const arrDoc = { updatedAt: null, data: Object.values(doc.data) }
ok(mapReportsDoc(arrDoc, { year: 2026, month: 12 }).totals.uniqueCases === 5, 'data dang mang van map dung')
const empty = mapReportsDoc(null, { year: 2026, month: 12 })
ok(empty.cases.length === 0 && empty.totals.rows === 0, 'doc null -> rong, khong crash')
const empty2 = mapReportsDoc({ data: {} }, { year: 2027, month: 1 })
ok(empty2.cases.length === 0 && empty2.totals.totalFeeTr === 0, 'doc data rong -> rong')

// ── 5) Trang thai lech nhau giua 2 phan: lay trang thai tien nhat ──
const mixed = mapReportsDoc({
  data: {
    a: { _id: 'a', group: 'X', msdl: '111', name: 'A', daily: { 3: { cases: [{ fee: 1000000, status: 'none', note: '999', policyNum: '' }] } } },
    b: { _id: 'b', group: 'Y', msdl: '222', name: 'B', daily: { 3: { cases: [{ fee: 1000000, status: 'issued', note: '999', policyNum: '7641' }] } } },
  },
}, { year: 2026, month: 12 })
ok(mixed.cases.length === 1 && mixed.cases[0].effectiveStatus === 'IF'
  && mixed.cases[0].policyNum === '7641', '2 phan lech trang thai -> case theo trang thai tien nhat (PH)')

// ── 6) dailyTop: port nguyen shape ban cu ──
ok(dailyTopMonthKey('2026-12-18') === '2026-12' && dailyTopMonthKey('2027-01-05') === '2027-1',
  'dailyTopMonthKey: thang khong pad 0 nhu ban cu')
const snapTop = buildDailyTopSnapshot('2026-12-18', {
  '1': { msdl: '1', agName: 'A', level: 'AG', unit: 'TUQ', fyp: 10.126, fyc: 2, ipNet: 8, caseNet: 1, apeNet: 9, netMp: 1, actFyc: 1, actCase: 1, fypYtd: 50, fycYtd: 20 },
  '2': { msdl: '2', agName: 'B', level: 'AG', unit: 'GB4', fyp: 0, fyc: 0, ipNet: 0, caseNet: 0, apeNet: 0, netMp: 1, actFyc: 0, actCase: 0, fypYtd: 0, fycYtd: 0 },
})
ok(snapTop.date === '2026-12-18' && snapTop.agents.length === 1 && snapTop.agents[0].code === '1',
  'dailyTop: chi giu TVV co phat sinh so lieu')
ok(near(snapTop.totals.fypThang, 10.13) && snapTop.totals.netManpower === 2
  && near(snapTop.agents[0].ape, 9), 'dailyTop: totals lam tron 2 chu so, dung khoa ban cu')

// ── 7) Khoa CHI-DOC reports + noi day trong ma nguon ──
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
const store = read('../src/lib/store.js')
ok(store.includes("fetchReportsDoc") && store.includes("doc(fs, 'reports', id)"),
  'store.js co fetchReportsDoc doc reports/{yyyy-m}')
ok(!/setDoc\(doc\(fs, 'reports'/.test(store) && !/updateDoc\(doc\(fs, 'reports'/.test(store)
  && !/deleteDoc\(doc\(fs, 'reports'/.test(store),
  'store.js TUYET DOI khong ghi reports (chi-doc)')
ok(store.includes('publishDailyTop') && store.includes('ga_d07/daily_top/'),
  'store.js co publishDailyTop ghi RTDB daily_top cho ban cu')
const sr = read('../src/components/SalesReport.jsx')
ok(sr.includes('mapReportsDoc') && sr.includes('fetchReportsDoc')
  && sr.includes('Đồng bộ từ Sales Report bản cũ'),
  'SalesReport uu tien nguon reports + dong nguon ro rang')
ok(sr.includes('Nguồn: Daily Sales'), 'SalesReport fallback Daily co ghi ro nguon')
const nap = read('../src/components/NapDuLieu.jsx')
ok(nap.includes('publishDailyTop(dataDate, parsed.agents)'),
  'NapDuLieu nap Daily day du thi day TOP 60 ban cu')
const fbCfg = read('../src/lib/firebaseConfig.js')
ok(fbCfg.includes('databaseURL'), 'config nhung san co databaseURL cho RTDB daily_top')

console.log('\nTAT CA TEST SALESREPORT-OLD DAT')
