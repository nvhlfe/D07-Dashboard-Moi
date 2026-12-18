// ─────────────────────────────────────────────────────────────
// store.js — Luu tru cho Dashboard D07 Moi.
//  - localStorage: snapshots gan nhat (d07moi_snapshots), lich su nap
//    (d07moi_history), muc tieu thang (d07moi_target_{yyyy-m}),
//    cau hinh Firebase cua nguoi dung (fb_config — cung key voi ban cu).
//  - Firestore (neu da cau hinh fb_config): collection daily_sales_tvv/{yyyy-mm-dd},
//    cung shape voi saveDailySalesDoc cua ban cu.
// App LUON chay duoc chi bang localStorage (offline/demo) khi chua co Firebase.
// ─────────────────────────────────────────────────────────────
import { initializeApp, getApps } from 'firebase/app'
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, setDoc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, query, orderBy } from 'firebase/firestore'
import { getStorage, ref as storageRef, uploadBytes, getDownloadURL, deleteObject, getBlob, listAll } from 'firebase/storage'
import { getDatabase, ref as rtdbRef, get as rtdbGet, set as rtdbSet } from 'firebase/database'
import { resolveFirebaseConfig } from './firebaseConfig'
import { reportsDocIds } from './salesReportOld.js'
import { buildDailyTopSnapshot, dailyTopMonthKey } from './dailyTop.js'
import { pruneSnapshots, journeyMonthYms, prevMonthYm, monthProbeDays, probeDaysBack, shiftYmd, localTodayYmd, LOCAL_CACHE_BUDGET } from './snapCache.js'

export const SNAP_KEY = 'd07moi_snapshots'
export const HIST_KEY = 'd07moi_history'
export const FB_KEY = 'fb_config'
export const ADJ_KEY = 'd07moi_adjustments'
export const AUDIT_KEY = 'd07moi_audit'
export const USER_NAME_KEY = 'd07moi_user_name'
export const targetKey = (year, month) => `d07moi_target_${year}-${month}`

// ── Snapshots local ──────────────────────────────────────────
export function loadLocalSnapshots() {
  try {
    const raw = localStorage.getItem(SNAP_KEY)
    if (!raw) return []
    const obj = JSON.parse(raw)
    return Object.values(obj)
      .filter((s) => s && s.date && s.data)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .map((s) => ({ id: s.date, data: s.data, savedAt: s.savedAt || null, fileName: s.fileName || '' }))
  } catch { return [] }
}

// mergeSnapshots nam o module thuan rieng (snapMerge.js) de test bang node
// duoc; re-export tai day cho cac noi dang import tu store.
export { mergeSnapshots } from './snapMerge.js'

// Ghi TOAN BO tap snapshot vao localStorage theo DUNG LUONG (khong theo
// so luong nhu truoc — 40 doc x ~600KB khong bao gio vua quota ~5MB):
// pruneSnapshots bo doc cu nhat ngoai TAP CAN (neededSnapIds) + cac id
// bat buoc giu (keepIds, vd doc vua nap) truoc. Neu setItem van loi quota
// (quota thuc te nho hon ngan sach) thi giam dan ngan sach roi thu lai;
// chi con doc moi nhat ma van loi -> bao ok:false de UI noi ro.
function writeSnapCache(entries, keepIds = []) {
  let budget = LOCAL_CACHE_BUDGET
  for (let attempt = 0; attempt < 4; attempt++) {
    const { kept, json } = pruneSnapshots(entries, { budget, keepIds })
    try {
      localStorage.setItem(SNAP_KEY, json)
      return { ok: true, kept: kept.length }
    } catch (e) {
      budget = Math.floor(budget / 2)
    }
  }
  return { ok: false, kept: 0, error: 'localStorage đầy — snapshot chỉ lưu trên Firebase (nếu đã kết nối).' }
}

/**
 * Luu lai tap snapshot DA GOP (may + may) vao cache local — App.reload
 * goi sau moi lan fetch may thanh cong, de lan mo sau (ke ca offline /
 * domain moi tung mo 1 lan) thay du lieu NGAY tu cache thay vi cho tai.
 */
export function persistSnapshots(snaps) {
  try { return writeSnapCache(snaps || [], []) } catch { return { ok: false, kept: 0 } }
}

export function saveLocalSnapshot(date, fileName, data) {
  const entries = loadLocalSnapshots()
  const next = entries.filter((e) => e.id !== date)
  next.push({ id: date, fileName: fileName || '', savedAt: new Date().toISOString(), data })
  // Doc vua nap LUON duoc giu trong cache (keepIds) ke ca khi no khong
  // thuoc tap can hien tai (vd nap lai file ngay cu).
  return writeSnapCache(next, [date])
}

// ── Lich su nap ──────────────────────────────────────────────
export function loadHistory() {
  try { return JSON.parse(localStorage.getItem(HIST_KEY) || '[]') } catch { return [] }
}
export function addHistory(entry) {
  const list = loadHistory()
  list.unshift(entry)
  try { localStorage.setItem(HIST_KEY, JSON.stringify(list.slice(0, 60))) } catch { /* bo qua neu tran */ }
  return list
}

// ── Muc tieu thang (trieu VND) ───────────────────────────────
export function getTarget(year, month) {
  try {
    const v = localStorage.getItem(targetKey(year, month))
    const n = v === null ? null : Number(v)
    return Number.isFinite(n) && n > 0 ? n : null
  } catch { return null }
}
export function setTarget(year, month, value) {
  try {
    if (value === null || value === undefined || value === '' || !(Number(value) > 0)) localStorage.removeItem(targetKey(year, month))
    else localStorage.setItem(targetKey(year, month), String(Number(value)))
  } catch { /* bo qua */ }
}

// ── Firebase config ───────────────────────────────────────────
// Mac dinh dung cau hinh D07 NHUNG SAN (lib/firebaseConfig.js) de app chay
// tren moi thiet bi khong can dan config. Nguoi dung van co the dan config
// khac (luu o fb_config nhu ban cu) — config dan tay duoc UU TIEN hon.
export function getFbOverride() {
  try {
    const raw = localStorage.getItem(FB_KEY)
    if (!raw) return null
    const cfg = JSON.parse(raw)
    return cfg && cfg.apiKey ? cfg : null
  } catch { return null }
}
export function getFbConfig() {
  return resolveFirebaseConfig()
}
export function setFbConfig(cfg) {
  try { localStorage.setItem(FB_KEY, JSON.stringify(cfg)) } catch { /* bo qua */ }
  _fb = null // buoc init lai voi config moi
}
export function clearFbConfig() {
  try { localStorage.removeItem(FB_KEY) } catch { /* bo qua */ }
  _fb = null
}
/** Parse block firebaseConfig dan vao (cung cach cua ban cu). Tra ve object hoac null. */
export function parseFirebaseConfigPaste(text) {
  try {
    const match = String(text || '').match(/\{[\s\S]*\}/)
    if (!match) return null
    const cleaned = match[0]
      .replace(/\/\/.*$/gm, '')
      .replace(/(\w+):/g, '"$1":')
      .replace(/'/g, '"')
    const parsed = JSON.parse(cleaned)
    return parsed && parsed.apiKey ? parsed : null
  } catch { return null }
}

// Tao instance Firestore voi PERSISTENT CACHE (IndexedDB): doc da tai
// 1 lan duoc phuc vu tu dia o cac lan mo sau — mo app thay du lieu gan
// nhu ngay, ke ca mang cham/offline. Nhieu tab cung luc dung
// persistentMultipleTabManager. Moi truong khong ho tro IndexedDB hoac
// Firestore da khoi tao truoc do (hot reload) -> initializeFirestore
// nem loi -> fallback getFirestore(app) (cache trong RAM nhu truoc),
// app khong bao gio vo vi buoc nay.
function createFirestore(app) {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    })
  } catch (e) {
    try { return getFirestore(app) } catch { return null }
  }
}

// ── Firebase singleton — 1 app instance dung chung cho Firestore va Auth ──
let _fb = null
export function getFirebaseApp() {
  const cfg = getFbConfig()
  if (!cfg) return null
  if (_fb && _fb.projectId === cfg.projectId) return _fb.app
  try {
    const existing = getApps().find((a) => a.options && a.options.projectId === cfg.projectId)
    const app = existing || initializeApp(cfg)
    _fb = { projectId: cfg.projectId, app, fs: createFirestore(app) }
    return _fb.app
  } catch (e) {
    console.error('[store] Firebase init failed:', e)
    return null
  }
}
export function getFirebaseFs() {
  const app = getFirebaseApp()
  return app ? _fb.fs : null
}

/**
 * Luu doc daily_sales_tvv/{ymd} — cung shape saveDailySalesDoc ban cu.
 * Tra { ok } de UI bao dung trang thai dong bo (khong throw nua).
 * Luu y: Rules chi cho user DA DANG NHAP ghi — chua dang nhap se ok:false.
 */
export async function saveDailyToFirestore(ymd, payload, updatedBy = null) {
  const fs = getFirebaseFs()
  if (!fs) return { ok: false, reason: 'no-config' }
  try {
    const updatedAt = new Date().toISOString()
    await setDoc(doc(fs, 'daily_sales_tvv', ymd), { ...payload, updatedAt, updatedBy })
    return { ok: true, updatedAt }
  } catch (e) {
    console.warn('[store] saveDailyToFirestore:', e)
    return { ok: false, reason: e?.code || 'remote-error' }
  }
}

/**
 * Doc Sales Report BAN CU cua thang: reports/{yyyy-m} (thang khong pad 0),
 * fallback key cu reports/{m}. CHI-DOC — tuyet doi khong ghi nguoc vao
 * reports (quet prudaily + ban cu la noi ghi duy nhat).
 * Tra { doc, sourceKey } khi co doc; { doc: null } khi thang chua co;
 * { doc: null, error } khi khong doc duoc (vd chua dang nhap / Rules chan)
 * de UI phan biet "chua co" voi "khong co quyen" ma fallback Daily.
 */
export async function fetchReportsDoc(year, month) {
  const fs = getFirebaseFs()
  if (!fs) return { doc: null, error: 'no-config' }
  try {
    for (const id of reportsDocIds(year, month)) {
      const snap = await getDoc(doc(fs, 'reports', id))
      if (snap.exists()) return { doc: snap.data(), sourceKey: id }
    }
    return { doc: null }
  } catch (e) {
    console.warn('[store] fetchReportsDoc:', e)
    return { doc: null, error: e?.code || 'remote-error' }
  }
}

/**
 * Day snapshot gon len RTDB ga_d07/daily_top/{yyyy-m} cho TOP 60 o Tong
 * Quan cua dashboard CU — cung co che publishDailyTop ban cu: chi ghi
 * khi ngay nap >= ngay dang luu (nhap bu file cu khong de so moi hon).
 * Best-effort: loi o day khong lam hong viec luu Daily chinh.
 * Tra { published, date?, reason? }.
 */
export async function publishDailyTop(ymd, agents) {
  const app = getFirebaseApp()
  const cfg = getFbConfig()
  if (!app || !cfg?.databaseURL) return { published: false, reason: 'no-database-url' }
  try {
    const node = rtdbRef(getDatabase(app), `ga_d07/daily_top/${dailyTopMonthKey(ymd)}`)
    const existing = await rtdbGet(node)
    const curDate = existing.exists() ? existing.val()?.date : null
    if (curDate && curDate > ymd) return { published: false, reason: 'older', date: curDate }
    await rtdbSet(node, buildDailyTopSnapshot(ymd, agents))
    return { published: true, date: ymd }
  } catch (e) {
    console.warn('[store] publishDailyTop:', e)
    return { published: false, reason: e?.code || 'remote-error' }
  }
}

// ── Doc snapshot Daily tu Firestore — CHI TAI DUNG DOC CAN ──────────
// Ban cu nhat truoc dung getDocs TOAN BO collection (~40 doc, ~20MB)
// chi de lay danh sach id — thu pham cham chinh khi mo app.
// Ban tiep theo dung query sap xep theo khoa __name__ (desc + limit)
// NHUNG project nay KHONG co composite index cho __name__ DESC nen
// Firestore nem FAILED-PRECONDITION ngay buoc dau -> fetch tra null
// -> app chi con cache may (sua gap 09/11/2026, da kiem chung bang SDK
// that tren project: ca desc+limit lan asc+limit-to-last deu loi index).
// Ban nay: DO DOC BANG getDoc THEO NGAY — id doc chinh la ngay du lieu
// 'yyyy-mm-dd' nen cu getDoc tung ngay ung vien (lui dan, danh sach
// ngay sinh thuan o snapCache.js) cho den khi trung doc ton tai.
// Khong dung bat ky query sap xep nao -> khong phu thuoc index.
// Tap doc dich (neededSnapIds trong snapCache.js):
//   1) 2 doc moi nhat tong the (moi nhat + lien truoc cho delta);
//   2) doc moi nhat cua thang truoc thang cua doc moi nhat (CF lien thang);
//   3) doc moi nhat cua tung thang trong nam cua doc moi nhat ma thang do
//      khong co so GA (Hanh trinh nam — thang co so GA khong can Daily).
const toEntry = (d) => ({ id: d.id, data: d.data(), savedAt: d.data()?.updatedAt || null })

// Tran do doc moi nhat / lien truoc: lui toi da 45 ngay tu ngay neo.
// Du lieu nap hang ngay nen dien hinh trung ngay o 1-2 lan do dau;
// 45 ngay chi la tran an toan khi nghi dai ngay.
const PROBE_MAX_DAYS = 45

/**
 * getDoc 1 doc daily_sales_tvv/{ymd}. Doc khong ton tai -> null (tiep
 * tuc do); LOI THAT (mang / rules / index...) -> THROW ra ngoai de
 * tang tren tra null TOAN CUC dung hanh vi cu (App roi ve cache may,
 * khong lay du lieu nua voi nua chung).
 */
async function fetchDocById(fs, ymd) {
  const d = await getDoc(doc(fs, 'daily_sales_tvv', ymd))
  return d.exists() ? toEntry(d) : null
}

/** Doc ton tai moi nhat khi do lui tu ngay neo, toi da maxDays ngay. */
async function fetchLatestDocBack(fs, anchorYmd, maxDays = PROBE_MAX_DAYS) {
  for (const ymd of probeDaysBack(anchorYmd, maxDays)) {
    const e = await fetchDocById(fs, ymd)
    if (e) return e
  }
  return null
}

/**
 * Doc moi nhat cua 1 thang 'yyyy-mm': do tu ngay cuoi thang lui ve
 * ngay 01 (monthProbeDays tinh dung so ngay cua thang, gom nam nhuan).
 * Ca thang khong co doc -> null.
 */
async function fetchLatestDocOfMonth(fs, ym) {
  for (const ymd of monthProbeDays(ym)) {
    const e = await fetchDocById(fs, ymd)
    if (e) return e
  }
  return null
}

/**
 * Doc tap snapshot CAN THIET tu daily_sales_tvv.
 * Tra ve [{id, data, savedAt}] sap xep tang dan theo ngay, [] neu chua co
 * doc nao, hoac null neu khong dung duoc Firebase / loi (App roi ve cache).
 */
export async function fetchFirestoreSnapshots() {
  const fs = getFirebaseFs()
  if (!fs) return null
  try {
    const byId = new Map()
    const add = (e) => { if (e && e.id && e.data) byId.set(e.id, e) }
    // 1) Doc moi nhat tong the: do lui tu HOM NAY (gio dia phuong cua
    // may chay). 45 ngay khong thay doc nao -> chua co du lieu tren may.
    const newestEntry = await fetchLatestDocBack(fs, localTodayYmd(), PROBE_MAX_DAYS)
    if (!newestEntry) return []
    add(newestEntry)
    const newest = newestEntry.id
    // Lien truoc (delta): tiep tuc do lui tu ngay truoc doc moi nhat.
    add(await fetchLatestDocBack(fs, shiftYmd(newest, -1), PROBE_MAX_DAYS))
    // 2) Doc moi nhat cua thang truoc (CF lien thang)
    add(await fetchLatestDocOfMonth(fs, prevMonthYm(newest)))
    // 3) Doc moi nhat cua cac thang Hanh trinh nam chua co trong tap
    const year = Number(newest.slice(0, 4))
    const newestYm = newest.slice(0, 7)
    for (const ym of journeyMonthYms(year)) {
      if (ym > newestYm) continue
      if ([...byId.keys()].some((id) => id.startsWith(`${ym}-`))) continue
      add(await fetchLatestDocOfMonth(fs, ym))
    }
    return [...byId.values()].sort((a, b) => String(a.id).localeCompare(String(b.id)))
  } catch (e) {
    console.error('[store] fetchFirestoreSnapshots:', e)
    return null
  }
}

/**
 * LAZY theo thang cho Sales Report: khi nguoi dung chon xem 1 thang chua
 * co trong snaps, chi tai doc MOI NHAT cua thang do + doc moi nhat cua
 * thang truoc no (cho tru CF) — khong tai san cac thang khac.
 * Tra ve mang entries (co the rong neu thang chua co du lieu tren may)
 * hoac null neu loi/khong dung duoc Firebase.
 */
export async function fetchMonthSnapshots(ym) {
  const fs = getFirebaseFs()
  if (!fs || !/^\d{4}-\d{2}$/.test(String(ym || ''))) return null
  try {
    const out = []
    const cur = await fetchLatestDocOfMonth(fs, ym)
    if (cur) out.push(cur)
    const prev = await fetchLatestDocOfMonth(fs, prevMonthYm(`${ym}-01`))
    if (prev) out.push(prev)
    return out.sort((a, b) => String(a.id).localeCompare(String(b.id)))
  } catch (e) {
    console.error('[store] fetchMonthSnapshots:', e)
    return null
  }
}

// ── Lop DIEU CHINH ho so (Sales Report) ──────────────────────
// adjustments: { [proposalNum]: { status, ipNet, note, updatedAt, updatedBy } }
// audit: [{ ts, proposalNum, changes, by }] — moi nhat truoc, toi da 200 muc.
// Luu local la chinh; Firestore (case_adjustments + audit_log) chi best-effort
// khi da co fb_config — loi thi bo qua, khong chan UI.
export function loadAdjustments() {
  try {
    const obj = JSON.parse(localStorage.getItem(ADJ_KEY) || '{}')
    return obj && typeof obj === 'object' ? obj : {}
  } catch { return {} }
}
export function loadAudit() {
  try {
    const arr = JSON.parse(localStorage.getItem(AUDIT_KEY) || '[]')
    return Array.isArray(arr) ? arr : []
  } catch { return [] }
}
export function getUserName() {
  try { return localStorage.getItem(USER_NAME_KEY) || '' } catch { return '' }
}
export function setUserName(name) {
  try {
    if (name) localStorage.setItem(USER_NAME_KEY, String(name))
    else localStorage.removeItem(USER_NAME_KEY)
  } catch { /* bo qua */ }
}
/**
 * Ghi 1 dieu chinh xuong local (adjustments + audit) va tra { adjustments, audit }.
 * adj: { status, ipNet, note } (truong nao khong doi thi de null/undefined).
 * changes: mo ta thay doi dang { field: { from, to } } de ghi audit.
 */
export function saveAdjustmentLocal(proposalNum, adj, changes, by) {
  const ts = new Date().toISOString()
  const adjustments = loadAdjustments()
  adjustments[proposalNum] = { ...adj, updatedAt: ts, updatedBy: by }
  try { localStorage.setItem(ADJ_KEY, JSON.stringify(adjustments)) } catch { /* tran quota: van tra state trong RAM */ }
  const audit = loadAudit()
  audit.unshift({ ts, proposalNum, changes, by })
  try { localStorage.setItem(AUDIT_KEY, JSON.stringify(audit.slice(0, 200))) } catch { /* bo qua */ }
  return { adjustments, audit: audit.slice(0, 200) }
}
// ── Ho so ca nhan (ca nhan hoa tung TVV) ─────────────────────
// Firestore user_profiles/{uid} {email, displayName, msdl, updatedAt} +
// cache localStorage 'd07moi_profile' theo uid (luon ghi cache truoc).
// Rules cho user_profiles can Lan publish ban firestore.rules moi —
// chua publish thi ghi may se loi: UI bao "da luu tren may nay".
export const PROFILE_KEY = 'd07moi_profile'
export function loadCachedProfile(uid) {
  if (!uid) return null
  try {
    const all = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}')
    return all && all[uid] ? all[uid] : null
  } catch { return null }
}
export function cacheProfile(uid, profile) {
  if (!uid || !profile) return
  try {
    const all = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}')
    all[uid] = profile
    localStorage.setItem(PROFILE_KEY, JSON.stringify(all))
  } catch { /* bo qua */ }
}
/** Doc profile: Firestore truoc, loi/khong co thi dung cache tren may. */
export async function fetchUserProfile(uid) {
  if (!uid) return null
  const fs = getFirebaseFs()
  if (fs) {
    try {
      const d = await getDoc(doc(fs, 'user_profiles', uid))
      if (d.exists()) {
        const p = d.data()
        cacheProfile(uid, p)
        return p
      }
    } catch (e) {
      console.warn('[store] fetchUserProfile (cloud):', e)
    }
  }
  return loadCachedProfile(uid)
}
/**
 * Luu profile: LUON ghi cache tren may; ghi Firestore best-effort.
 * Tra { ok: true, cloud: boolean, profile } — cloud=false khi Rules chua
 * cho ghi user_profiles hoac loi mang, UI se bao ro cho nguoi dung.
 * status ('pending'|'approved'|'blocked' — duyet tai khoan): chi ghi khi
 * duoc truyen vao; khong truyen thi GIU status da co trong cache (user sua
 * ten khong duoc ghi de mat trang thai duyet).
 */
export async function saveUserProfile(uid, profile) {
  const prev = loadCachedProfile(uid)
  const clean = {
    email: profile?.email || '',
    displayName: profile?.displayName || '',
    msdl: profile?.msdl ? String(profile.msdl).trim() : '',
    status: profile?.status || prev?.status || '',
    canSalesReport: profile?.canSalesReport !== undefined ? profile.canSalesReport === true : prev?.canSalesReport === true,
    canViewUnit: profile?.canViewUnit !== undefined ? profile.canViewUnit === true : prev?.canViewUnit === true,
    // Avatar (URL tren Storage + moc doi): chi doi khi duoc truyen vao,
    // khong truyen thi GIU ban da co trong cache — sua ten/MSDL o form
    // Tai khoan khong duoc ghi de mat anh dai dien.
    avatarUrl: profile?.avatarUrl !== undefined ? (profile.avatarUrl || '') : (prev?.avatarUrl || ''),
    avatarUpdatedAt: profile?.avatarUpdatedAt !== undefined ? (profile.avatarUpdatedAt || '') : (prev?.avatarUpdatedAt || ''),
    updatedAt: new Date().toISOString(),
  }
  cacheProfile(uid, clean)
  const fs = getFirebaseFs()
  let cloud = false
  if (fs && uid) {
    try {
      // Giu quyen Sales Report + avatar da co tren may: cache may nay co
      // the chua co cac truong nay trong khi ban may da co — doc ban may
      // hien tai truoc khi ghi de, tranh lam mat quyen Admin da cap /
      // anh dai dien da tai len tu thiet bi khac.
      try {
        const cur = await getDoc(doc(fs, 'user_profiles', uid))
        if (cur.exists()) {
          const cd = cur.data() || {}
          let restored = false
          if (cd.canSalesReport === true && !clean.canSalesReport) { clean.canSalesReport = true; restored = true }
          if (cd.canViewUnit === true && !clean.canViewUnit) { clean.canViewUnit = true; restored = true }
          if (cd.avatarUrl && !clean.avatarUrl) {
            clean.avatarUrl = cd.avatarUrl
            clean.avatarUpdatedAt = cd.avatarUpdatedAt || clean.avatarUpdatedAt
            restored = true
          }
          if (restored) cacheProfile(uid, clean)
        }
      } catch { /* bo qua — ghi tiep bang ban local */ }
      await setDoc(doc(fs, 'user_profiles', uid), clean)
      cloud = true
    } catch (e) {
      console.warn('[store] saveUserProfile (cloud):', e)
    }
  }
  return { ok: true, cloud, profile: clean }
}

/**
 * Doc TOAN BO user_profiles (cho panel Duyet tai khoan cua Admin chinh).
 * Tra { ok: true, list } — list sap xep: pending truoc, roi approved, blocked;
 * trong nhom thi theo email. Loi (chua dang nhap Admin / Rules chua publish
 * ban cho Admin doc tat ca) -> { ok: false, error }.
 */
export async function fetchAllProfiles() {
  const fs = getFirebaseFs()
  if (!fs) return { ok: false, error: 'no-config' }
  try {
    const snap = await getDocs(collection(fs, 'user_profiles'))
    const list = []
    snap.forEach((d) => {
      const p = d.data() || {}
      list.push({
        uid: d.id,
        email: p.email || '',
        displayName: p.displayName || '',
        msdl: p.msdl || '',
        status: p.status || '',
        canSalesReport: p.canSalesReport === true,
        canViewUnit: p.canViewUnit === true,
        // avatarUrl: Admin chinh can de hien anh dai dien cua MOI TVV o
        // tab Tinh Anh (avatarMap trong App) — truoc day fetchAllProfiles
        // khong tra truong nay nen Admin khong thay avatar TVV duoc.
        avatarUrl: p.avatarUrl || '',
        updatedAt: p.updatedAt || '',
      })
    })
    const rank = (s) => (s === 'pending' ? 0 : s === 'blocked' ? 2 : 1)
    list.sort((a, b) => rank(a.status) - rank(b.status) || String(a.email || a.msdl).localeCompare(String(b.email || b.msdl)))
    return { ok: true, list }
  } catch (e) {
    console.warn('[store] fetchAllProfiles:', e)
    return { ok: false, error: e?.code || 'remote-error' }
  }
}

/**
 * Admin chinh dat trang thai duyet cho 1 tai khoan: ghi merge
 * user_profiles/{uid} { status, statusUpdatedAt } — khong dong cac truong khac.
 * Tra true neu ghi may thanh cong, false neu loi.
 */
export async function adminSetProfileStatus(uid, status) {
  const fs = getFirebaseFs()
  if (!fs || !uid) return false
  try {
    await setDoc(doc(fs, 'user_profiles', uid), { status, statusUpdatedAt: new Date().toISOString() }, { merge: true })
    return true
  } catch (e) {
    console.warn('[store] adminSetProfileStatus:', e)
    return false
  }
}

/**
 * Admin chinh cap / thu hoi quyen xem Sales Report cho 1 tai khoan:
 * ghi merge user_profiles/{uid} { canSalesReport } — khong dong truong khac.
 * Tra true neu ghi may thanh cong, false neu loi.
 */
export async function adminSetSalesReport(uid, allowed) {
  const fs = getFirebaseFs()
  if (!fs || !uid) return false
  try {
    await setDoc(doc(fs, 'user_profiles', uid), { canSalesReport: !!allowed, salesReportUpdatedAt: new Date().toISOString() }, { merge: true })
    return true
  } catch (e) {
    console.warn('[store] adminSetSalesReport:', e)
    return false
  }
}

/**
 * Admin chinh cap / thu hoi quyen xem muc Phong (Unit) trong tab Tinh
 * Anh cho 1 tai khoan: ghi merge user_profiles/{uid} { canViewUnit } —
 * khong dong truong khac. Tra true neu ghi may thanh cong.
 */
export async function adminSetUnitView(uid, allowed) {
  const fs = getFirebaseFs()
  if (!fs || !uid) return false
  try {
    await setDoc(doc(fs, 'user_profiles', uid), { canViewUnit: !!allowed, unitViewUpdatedAt: new Date().toISOString() }, { merge: true })
    return true
  } catch (e) {
    console.warn('[store] adminSetUnitView:', e)
    return false
  }
}

// ── Thu vien Memo · Thi dua · Tai lieu ───────────────────────
// Firestore collection `memos` (metadata + URL) + Firebase Storage
// `memos/{memoId}/original.pdf`. Xem memo = DOC PDF TRUC TIEP trong
// khung nhung + nut Tai ve (doi tu phuong an tach anh sang truc tiep
// theo yeu cau cua Lan 08/11/2026 — bo han phu thuoc chunk pdfSplit).
// Dieu kien chay that: Lan bat Storage tren Firebase Console + publish
// firestore.rules & storage.rules. Chua publish -> cac ham duoi day tra
// loi TIENG VIET, app khong crash (UI hien ghi chu huong dan).
export function getFirebaseStorage() {
  const app = getFirebaseApp()
  if (!app) return null
  try { return getStorage(app) } catch (e) {
    console.error('[store] getStorage failed:', e)
    return null
  }
}

const MEMO_ERR_HINT = 'Có thể kho lưu trữ (Storage) / Rules chưa được bật ở Firebase Console — Admin chính cần bật Storage và publish firestore.rules + storage.rules rồi thử lại.'
function memoErrMsg(e, fallback) {
  const code = e?.code || ''
  if (code.includes('permission-denied') || code.includes('unauthorized')) {
    return `Chưa có quyền với thư viện memo. ${MEMO_ERR_HINT}`
  }
  if (code.includes('storage/object-not-found') || code.includes('not-found')) {
    return 'Không tìm thấy file trên kho lưu trữ — file có thể đã bị xoá ở nơi khác.'
  }
  return `${fallback} ${MEMO_ERR_HINT}`
}

/** Doc danh sach memo (moi nhat truoc theo createdAt). Loi -> { memos: [], error }. */
export async function fetchMemos() {
  const fs = getFirebaseFs()
  if (!fs) return { memos: [], error: 'no-config' }
  try {
    const snap = await getDocs(query(collection(fs, 'memos'), orderBy('createdAt', 'desc')))
    const memos = []
    snap.forEach((d) => memos.push({ id: d.id, ...(d.data() || {}) }))
    return { memos, error: '' }
  } catch (e) {
    console.warn('[store] fetchMemos:', e)
    return { memos: [], error: memoErrMsg(e, 'Chưa đọc được thư viện memo.') }
  }
}

/**
 * Tai PDF goc len Storage (xem truc tiep, khong tach anh nua).
 * Tra { ok, pdfUrl, pdfPath, pages: [], pagePaths: [] } hoac { ok: false, error }.
 * (pages/pagePaths giu rong de cung khuon du lieu voi memo kieu cu.)
 */
export async function uploadMemoPdf(memoId, pdfFile) {
  const st = getFirebaseStorage()
  if (!st) return { ok: false, error: `Chưa kết nối được kho lưu trữ (Storage). ${MEMO_ERR_HINT}` }
  try {
    const pdfPath = `memos/${memoId}/original.pdf`
    const pdfRef = storageRef(st, pdfPath)
    await uploadBytes(pdfRef, pdfFile, { contentType: 'application/pdf' })
    const pdfUrl = await getDownloadURL(pdfRef)
    return { ok: true, pdfUrl, pdfPath, pages: [], pagePaths: [] }
  } catch (e) {
    console.warn('[store] uploadMemoPdf:', e)
    return { ok: false, error: memoErrMsg(e, 'Tải file memo lên không thành công.') }
  }
}

/**
 * Tai anh bia (JPEG trang 1) cua memo len Storage memos/{id}/cover.jpg.
 * Tra { ok, coverUrl } hoac { ok: false, error }. Tao bia la thao tac PHU
 * (sau khi da dang PDF thanh cong) — loi o day khong lam hong memo.
 */
export async function uploadMemoCover(memoId, blob) {
  const st = getFirebaseStorage()
  if (!st) return { ok: false, error: `Chưa kết nối được kho lưu trữ (Storage). ${MEMO_ERR_HINT}` }
  if (!memoId || !blob) return { ok: false, error: 'Thiếu dữ liệu để tải ảnh bìa memo.' }
  try {
    const coverRef = storageRef(st, `memos/${memoId}/cover.jpg`)
    await uploadBytes(coverRef, blob, { contentType: 'image/jpeg' })
    const coverUrl = await getDownloadURL(coverRef)
    return { ok: true, coverUrl }
  } catch (e) {
    console.warn('[store] uploadMemoCover:', e)
    return { ok: false, error: memoErrMsg(e, 'Tải ảnh bìa memo lên không thành công.') }
  }
}

/**
 * Tai 1 anh trang memo (JPEG do pdfjs tach tu PDF goc) len Storage
 * memos/{id}/page-{index}.jpg — index tu 1, dung thu tu trang cua
 * memo. Tra { ok, url, path }.
 */
export async function uploadMemoPageImage(memoId, index, blob) {
  const st = getFirebaseStorage()
  if (!st) return { ok: false, error: `Chưa kết nối được kho lưu trữ (Storage). ${MEMO_ERR_HINT}` }
  if (!memoId || !blob || !(Number(index) >= 1)) return { ok: false, error: 'Thiếu dữ liệu để tải ảnh trang memo.' }
  try {
    const path = `memos/${memoId}/page-${index}.jpg`
    const pageRef = storageRef(st, path)
    await uploadBytes(pageRef, blob, { contentType: 'image/jpeg' })
    const url = await getDownloadURL(pageRef)
    return { ok: true, url, path }
  } catch (e) {
    console.warn('[store] uploadMemoPageImage:', e)
    return { ok: false, error: memoErrMsg(e, 'Tải ảnh trang memo lên không thành công.') }
  }
}

/**
 * Don cac file DA tai len cua 1 memo (dung khi dang bang anh bi loi giua
 * chung: huy cac trang da len truoc khi tao doc, tranh rac tren Storage).
 * Bo qua moi loi tung file — day la thao tac don dep phu.
 */
export async function cleanupMemoFiles(paths) {
  const st = getFirebaseStorage()
  if (!st || !Array.isArray(paths)) return
  for (const p of paths.filter(Boolean)) {
    try { await deleteObject(storageRef(st, p)) } catch (e) { /* bo qua: chi la don dep */ }
  }
}

/** Ghi/ghi de truong coverUrl vao doc memos/{id} (merge, giu nguyen cac truong khac). */
export async function setMemoCoverUrl(memoId, coverUrl) {
  const fs = getFirebaseFs()
  if (!fs || !memoId || !coverUrl) return { ok: false, error: 'Thiếu dữ liệu để lưu ảnh bìa memo.' }
  try {
    await setDoc(doc(fs, 'memos', memoId), { coverUrl }, { merge: true })
    return { ok: true }
  } catch (e) {
    console.warn('[store] setMemoCoverUrl:', e)
    return { ok: false, error: memoErrMsg(e, 'Lưu ảnh bìa memo không thành công.') }
  }
}

/**
 * Ghi ket qua TACH TRANG ANH vao doc memos/{id} (merge): pages[] +
 * pagePaths[] + pageCount + coverUrl (= trang 1). Dung cho ca luong
 * dang PDF moi (tach ngay khi dang) lan luong tu tach cho memo cu
 * chua co pages[] khi Admin mo chi tiet.
 */
export async function setMemoPages(memoId, { pages, pagePaths, pageCount, coverUrl } = {}) {
  const fs = getFirebaseFs()
  if (!fs || !memoId || !Array.isArray(pages) || !pages.length) {
    return { ok: false, error: 'Thiếu dữ liệu để lưu trang ảnh memo.' }
  }
  try {
    await setDoc(doc(fs, 'memos', memoId), {
      pages,
      pagePaths: Array.isArray(pagePaths) ? pagePaths : [],
      pageCount: Number(pageCount) || pages.length,
      coverUrl: coverUrl || pages[0],
    }, { merge: true })
    return { ok: true }
  } catch (e) {
    console.warn('[store] setMemoPages:', e)
    return { ok: false, error: memoErrMsg(e, 'Lưu trang ảnh memo không thành công.') }
  }
}

/**
 * Sua cac truong CHU cua doc memos/{id} (nut ✏️ Sửa cho Admin):
 * chi ghi cac truong truyen vao bang updateDoc — file PDF goc, trang
 * anh, coverUrl... giu nguyen vi khong nam trong fields.
 */
export async function updateMemoDoc(memoId, fields) {
  const fs = getFirebaseFs()
  if (!fs || !memoId || !fields || typeof fields !== 'object') {
    return { ok: false, error: 'Thiếu dữ liệu để sửa memo.' }
  }
  try {
    await updateDoc(doc(fs, 'memos', memoId), fields)
    return { ok: true }
  } catch (e) {
    console.warn('[store] updateMemoDoc:', e)
    return { ok: false, error: memoErrMsg(e, 'Lưu chỉnh sửa memo không thành công.') }
  }
}

/**
 * Lay Blob PDF goc cua memo qua Firebase Storage SDK (getBlob theo ref)
 * — dung de tu tao bia cho memo da dang thieu coverUrl. Dung SDK thay vi
 * fetch URL tho de tranh vuong CORS cua bucket. Tra Blob hoac null.
 */
export async function fetchMemoPdfBlob(memoId) {
  const st = getFirebaseStorage()
  if (!st || !memoId) return null
  try {
    return await getBlob(storageRef(st, `memos/${memoId}/original.pdf`))
  } catch (e) {
    console.warn('[store] fetchMemoPdfBlob:', e)
    return null
  }
}

/** Tao doc Firestore memos/{id} (id do UI tu sinh) — tra { ok, id } hoac { ok: false, error }. */
export async function createMemoDoc(data) {
  const fs = getFirebaseFs()
  if (!fs) return { ok: false, error: `Chưa kết nối được Firebase. ${MEMO_ERR_HINT}` }
  try {
    const { id, ...body } = data || {}
    if (id) {
      await setDoc(doc(fs, 'memos', id), body)
      return { ok: true, id }
    }
    const ref = await addDoc(collection(fs, 'memos'), body)
    return { ok: true, id: ref.id }
  } catch (e) {
    console.warn('[store] createMemoDoc:', e)
    return { ok: false, error: memoErrMsg(e, 'Lưu thông tin memo không thành công.') }
  }
}

/**
 * Xoa memo o ca 3 noi: doc Firestore + PDF goc + tung anh trang tren Storage.
 * Loi tung phan van tiep tuc cac phan con lai; tra { ok, errors: [msg] } —
 * ok = true chi khi xoa sach (doc Firestore la phan bat buoc).
 */
export async function deleteMemoEverywhere(memo) {
  const errors = []
  const fs = getFirebaseFs()
  let docOk = false
  if (fs && memo?.id) {
    try { await deleteDoc(doc(fs, 'memos', memo.id)); docOk = true } catch (e) {
      console.warn('[store] deleteMemo doc:', e)
      errors.push(memoErrMsg(e, 'Xoá thông tin memo không thành công.'))
    }
  } else {
    errors.push('Chưa kết nối được Firebase để xoá memo.')
  }
  const st = getFirebaseStorage()
  if (st && memo?.id) {
    // Tap duong dan du phong (khi listAll khong chay duoc): PDF goc +
    // anh bia + tung anh trang — theo pagePaths da luu trong doc, cong
    // dung path page-{i}.jpg tu pageCount/so trang (memo dang bang anh).
    const paths = new Set([
      memo?.pdfPath,
      ...(Array.isArray(memo?.pagePaths) ? memo.pagePaths : []),
      `memos/${memo.id}/cover.jpg`,
    ].filter(Boolean))
    const pageTotal = Math.max(
      Number(memo?.pageCount) || 0,
      Array.isArray(memo?.pages) ? memo.pages.length : 0,
    )
    for (let i = 1; i <= pageTotal; i += 1) paths.add(`memos/${memo.id}/page-${i}.jpg`)
    // Uu tien: liet ke TOAN BO file duoi memos/{id}/ bang listAll cua
    // Storage SDK (bat ke ten file: original.pdf, cover.jpg, page-*.jpg)
    // roi xoa tung file. listAll loi (rules/quyen) -> van xoa theo tap
    // du phong o tren, khong lam hong luong xoa.
    try {
      const listed = await listAll(storageRef(st, `memos/${memo.id}`))
      listed.items.forEach((it) => paths.add(it.fullPath))
      for (const pre of listed.prefixes) {
        const sub = await listAll(pre)
        sub.items.forEach((it) => paths.add(it.fullPath))
      }
    } catch (e) {
      console.warn('[store] deleteMemo listAll:', e)
    }
    for (const p of paths) {
      try { await deleteObject(storageRef(st, p)) } catch (e) {
        if (!String(e?.code || '').includes('object-not-found')) {
          console.warn('[store] deleteMemo file:', p, e)
          errors.push(`Chưa xoá được file ${p} trên kho lưu trữ.`)
        }
      }
    }
  }
  return { ok: docOk && errors.length === 0, docOk, errors }
}

// ── Avatar TVV ───────────────────────────────────────────────
// Anh dai dien cua tung TVV: nen phia client (canvas cat vuong giua,
// toi da 256x256, JPEG ~0.85) roi tai len Storage `avatars/{uid}/avatar.jpg`;
// URL luu vao user_profiles (truong avatarUrl — saveUserProfile da giu
// truong nay nhu status/canSalesReport). Dieu kien chay that: Lan publish
// storage.rules ban co match /avatars (chi chinh user ghi file cua minh).
// Chua publish -> tra loi TIENG VIET, app khong crash.
function avatarErrMsg(e) {
  const code = e?.code || ''
  if (code.includes('permission-denied') || code.includes('unauthorized')) {
    return `Chưa có quyền tải ảnh lên kho lưu trữ. ${MEMO_ERR_HINT}`
  }
  return `Đổi ảnh không thành công. ${MEMO_ERR_HINT}`
}

/**
 * Tai avatar moi cua user: Blob JPEG 256x256 DA duoc cat/canh san o khung
 * chinh anh (CaNhan AvatarEditor — keo/zoom roi moi bam Luu) -> Storage
 * avatars/{uid}/avatar.jpg -> ghi avatarUrl vao user_profiles cua CHINH
 * user (giu nguyen status / canSalesReport / cac truong khac qua
 * saveUserProfile).
 * Tra { ok, avatarUrl, profile, cloud } hoac { ok: false, error }.
 */
export async function uploadAvatar(uid, blob) {
  if (!uid) return { ok: false, error: 'Bạn chưa đăng nhập.' }
  if (!blob) return { ok: false, error: 'Chưa chọn ảnh.' }
  if (blob.type && !String(blob.type).startsWith('image/')) {
    return { ok: false, error: 'File đã chọn không phải ảnh — vui lòng chọn file ảnh (JPG/PNG…).' }
  }
  const st = getFirebaseStorage()
  if (!st) return { ok: false, error: `Chưa kết nối được kho lưu trữ (Storage). ${MEMO_ERR_HINT}` }
  try {
    const path = `avatars/${uid}/avatar.jpg`
    const r = storageRef(st, path)
    await uploadBytes(r, blob, { contentType: 'image/jpeg' })
    const avatarUrl = await getDownloadURL(r)
    // Giu nguyen cac truong profile khac: uu tien cache may, cache trong
    // (may moi dang nhap) thi doc ban may truoc khi ghi.
    let prev = loadCachedProfile(uid)
    if (!prev) prev = (await fetchUserProfile(uid)) || {}
    const saved = await saveUserProfile(uid, {
      ...prev,
      email: prev.email || '',
      avatarUrl,
      avatarUpdatedAt: new Date().toISOString(),
    })
    return { ok: true, avatarUrl, profile: saved.profile, cloud: saved.cloud }
  } catch (e) {
    console.warn('[store] uploadAvatar:', e)
    return { ok: false, error: avatarErrMsg(e) }
  }
}

/** Best-effort ghi Firestore: case_adjustments/{proposalNum} + audit_log. Khong bao gio throw. */
export async function saveAdjustmentRemote(proposalNum, adj, changes, by) {
  const fs = getFirebaseFs()
  if (!fs) return { ok: false, reason: 'no-config' }
  const ts = new Date().toISOString()
  try {
    await setDoc(doc(fs, 'case_adjustments', proposalNum), { ...adj, proposalNum, updatedAt: ts, updatedBy: by })
    await addDoc(collection(fs, 'audit_log'), { ts, proposalNum, changes, by, source: 'dashboard-d07-moi' })
    return { ok: true }
  } catch (e) {
    console.warn('[store] saveAdjustmentRemote best-effort failed:', e)
    return { ok: false, reason: 'remote-error' }
  }
}
