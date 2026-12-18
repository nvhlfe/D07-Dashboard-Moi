// ─────────────────────────────────────────────────────────────
// dailyTop.js — Snapshot gon Daily Sales cho TOP 60 o Tong Quan cua
// dashboard CU (RTDB ga_d07/daily_top/{yyyy-m}). Port nguyen
// buildDailyTopSnapshot tu ban cu (d07-manmark-fix src/lib/db.js) de
// nap Daily o ban MOI cung cap nhat duoc TOP 60 ban cu — Lan chi can
// nap 1 lan. Phan ghi RTDB nam o store.js (publishDailyTop).
// ─────────────────────────────────────────────────────────────

export const DAILY_TOP_MAX_AGENTS = 150
const nz = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const r2 = (v) => Math.round(nz(v) * 100) / 100

/** Khoa thang cua daily_top: "2026-12" / "2027-1" (thang khong pad 0, nhu ban cu). */
export function dailyTopMonthKey(ymd) {
  const [y, m] = String(ymd || '').split('-').map(Number)
  return `${y}-${m}`
}

/** Dung snapshot tu `agents` (object msdl -> TVV) da parse tu sheet Agent. */
export function buildDailyTopSnapshot(ymd, agents) {
  const list = Object.values(agents || {})
  const sum = (k) => list.reduce((s, a) => s + nz(a[k]), 0)
  const totals = {
    netManpower: sum('netMp'),
    fypThang: r2(sum('fyp')),
    fycThang: r2(sum('fyc')),
    apeNet: r2(sum('apeNet')),
    ipNet: r2(sum('ipNet')),
    caseNet: r2(sum('caseNet')),
    activeFyc: sum('actFyc'),
    activeCase: sum('actCase'),
    fypYtd: r2(sum('fypYtd')),
    fycYtd: r2(sum('fycYtd')),
  }
  const top = list
    .filter((a) => nz(a.fyp) > 0 || nz(a.fyc) > 0 || nz(a.ipNet) > 0 || nz(a.caseNet) > 0)
    .sort((a, b) => nz(b.fyp) - nz(a.fyp) || nz(b.fyc) - nz(a.fyc))
    .slice(0, DAILY_TOP_MAX_AGENTS)
    .map((a) => ({
      code: String(a.msdl), name: a.agName || '', level: a.level || '', unit: a.unit || '',
      fyp: r2(a.fyp), fyc: r2(a.fyc), ipNet: r2(a.ipNet), caseNet: nz(a.caseNet), ape: r2(a.apeNet),
    }))
  return { date: ymd, updatedAt: new Date().toISOString(), totals, agents: top }
}
