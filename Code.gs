/**
 * ==================================================================
 *  የእኔ ካሜራ — የጉግል ድራይቭ መቀበያ (Google Apps Script)
 * ==================================================================
 *  ይህ ኮድ በጉግል አካውንትዎ ውስጥ ይሰራል። ካሜራው የሚልካቸውን ፎቶዎች
 *  ተቀብሎ በጉግል ድራይቭዎ "የእኔ ካሜራ" ፎልደር ውስጥ ያስቀምጣል።
 *
 *  አዘገጃጀት (አንድ ጊዜ ብቻ)
 *   1. planetalnorzelalem@gmail.com ገብተው https://script.google.com ይክፈቱ
 *   2. "New project" ይጫኑ፤ ያለውን ኮድ በሙሉ ሰርዘው ይህን በሙሉ ይለጥፉ
 *   3. ከታች ያለውን KEY ወደ የራስዎ ሚስጥር ቁልፍ ይቀይሩ፤ ከዚያ 💾 Save
 *   4. Deploy ➜ New deployment ➜ ⚙ (Select type) ➜ Web app
 *         Execute as ........ Me
 *         Who has access .... Anyone
 *      ➜ Deploy
 *   5. "Authorize access" ➜ አካውንቱን ይምረጡ ➜ Advanced ➜
 *      "Go to ... (unsafe)" ➜ Allow   (የራስዎ ኮድ ስለሆነ ችግር የለውም)
 *   6. የሚሰጥዎትን "Web app URL" (በ /exec የሚያልቀውን) ይቅዱ
 *   7. በካሜራው ⚙ ቅንብር ውስጥ URL እና KEY ያስገቡ ➜ "ሞክር" ➜ "አስቀምጥ"
 *
 *  ድራይቩ ሲሞላ፦ ይህንኑ ኮድ በሌላ የጂሜይል አካውንት ደግመው ያዘጋጁ፤
 *  አዲሱን URL በካሜራው ቅንብር ውስጥ "አዲስ አድራሻ ጨምር" ብለው ያስገቡ።
 *
 *  ኮዱን ወደፊት ካስተካከሉ፦ Deploy ➜ Manage deployments ➜ ✏ ➜
 *  Version: New version ➜ Deploy   (URL አይቀየርም)
 * ==================================================================
 */

const KEY = 'MyCam-2026';            // ← ሚስጥር ቁልፍ — በካሜራው ውስጥም ይኸው ይገባል
const DEFAULT_FOLDER = 'የእኔ ካሜራ';  // ← ዋናው ፎልደር (ካሜራው ሌላ ስም ከላከ ያንን ይጠቀማል)

function doGet() {
  return out_({ ok: true, app: 'mycam', message: 'የእኔ ካሜራ መቀበያ እየሰራ ነው ✓' });
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    return out_({ ok: false, code: 'bad_request', error: 'የተላከው መረጃ ትክክል አይደለም' });
  }
  if (!req || req.key !== KEY) {
    return out_({ ok: false, code: 'unauthorized', error: 'ቁልፉ (KEY) አይዛመድም' });
  }
  try {
    if (req.action === 'info') return out_(info_(req));
    if (req.action === 'upload') return out_(upload_(req));
    return out_({ ok: false, code: 'bad_action', error: 'ያልታወቀ ትዕዛዝ' });
  } catch (err) {
    const msg = String((err && err.message) || err);
    const full = /storage quota|quota has been exceeded|insufficient storage|not enough storage|storage.{0,20}full/i.test(msg);
    return out_({ ok: false, code: full ? 'full' : 'error', error: msg, email: email_(), storage: safeStorage_() });
  }
}

/** የግንኙነት ሙከራ፦ አካውንት፣ የማከማቻ መጠን እና ፎልደር */
function info_(req) {
  const folder = folder_(req.folder, '');
  const st = storage_();
  return {
    ok: true,
    email: email_(),
    used: st.used,
    limit: st.limit,
    folderName: folder.getName(),
    folderUrl: folder.getUrl()
  };
}

/** ፎቶ መቀበልና ማስቀመጥ */
function upload_(req) {
  if (!req.data) return { ok: false, code: 'bad_request', error: 'ፎቶው አልደረሰም' };
  const name = clean_(req.name) || ('IMG_' + Date.now() + '.jpg');
  const bytes = Utilities.base64Decode(req.data);
  const st = storage_();

  if (st.limit > 0 && st.used + bytes.length > st.limit) {
    return { ok: false, code: 'full', error: 'ጉግል ድራይቭ ሞልቷል', email: email_(), storage: st };
  }

  const folder = folder_(req.folder, req.sub);

  // ኔትወርክ ተቋርጦ ካሜራው ደግሞ ሲልክ ተመሳሳይ ፎቶ ሁለት ጊዜ እንዳይቀመጥ
  const same = folder.getFilesByName(name);
  if (same.hasNext()) {
    const f = same.next();
    return { ok: true, duplicate: true, id: f.getId(), url: f.getUrl(), email: email_(), storage: st };
  }

  const file = folder.createFile(Utilities.newBlob(bytes, req.mimeType || 'image/jpeg', name));
  return {
    ok: true,
    id: file.getId(),
    url: file.getUrl(),
    email: email_(),
    storage: { used: st.used + bytes.length, limit: st.limit }
  };
}

function folder_(rootName, sub) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    let f = child_(DriveApp.getRootFolder(), clean_(rootName) || DEFAULT_FOLDER);
    const s = clean_(sub);
    if (s) f = child_(f, s);
    return f;
  } finally {
    lock.releaseLock();
  }
}

function child_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function storage_() {
  return { used: DriveApp.getStorageUsed(), limit: DriveApp.getStorageLimit() };
}

function safeStorage_() {
  try { return storage_(); } catch (e) { return null; }
}

function email_() {
  try { return Session.getEffectiveUser().getEmail() || ''; } catch (e) { return ''; }
}

function clean_(s) {
  return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 120);
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/** (አማራጭ) ከ Deploy በፊት ፈቃድ ለመስጠትና ለመፈተሽ ይህን ይምረጡና ▶ Run ይጫኑ */
function testSetup() {
  const st = storage_();
  const f = folder_(DEFAULT_FOLDER, '');
  Logger.log('አካውንት: ' + email_());
  Logger.log('ፎልደር: ' + f.getUrl());
  Logger.log('ማከማቻ: ' + (st.used / 1073741824).toFixed(2) + ' GB / ' +
             (st.limit / 1073741824).toFixed(2) + ' GB');
}
