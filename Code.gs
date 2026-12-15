// =================================================================================
// UNIT SCHOOL 2.0 | Military settings + server authenticated APIs (SystemCore.gs and GameSecurity.gs required)
// รวมทุกระบบ: สอบ, เกมเศรษฐี, เอาชีวิตรอด, กู้ระเบิด, แฟลชการ์ด, ลานประลอง, คลังความรู้, ร้านค้า PX, ห้องสอบสด, และ ภารกิจประจำวัน
// เพิ่มประสิทธิภาพด้วย CacheService และ LockService ป้องกันระบบล่ม
// =================================================================================

let _config = null;
// [FIX] คืนค่าว่างแทนการ throw ถ้า property ไม่มีค่า — ป้องกันทั้งระบบล่มเพราะลืมตั้งค่า
// property ที่ไม่จำเป็นจริงๆ (เช่น APP_NAME, COLOR_PRIMARY ฯลฯ ซึ่งมี fallback อยู่แล้วปลายทาง)
function getConfig(key) {
  if (!_config) {
    _config = PropertiesService.getScriptProperties().getProperties();
    if (!_config.TIMEZONE) _config.TIMEZONE = 'Asia/Bangkok';
    if (!_config.EXAM_TIME_MINUTES) _config.EXAM_TIME_MINUTES = '20';
  }
  return _config[key] || '';
}

// ใช้กับ property ที่จำเป็นต่อการทำงานจริงๆ เท่านั้น (ไม่มี property เหล่านี้ = ทำงานต่อไม่ได้)
function getConfigRequired(key) {
  const val = getConfig(key);
  if (!val) throw new Error(`Script Property "${key}" ยังไม่ได้ตั้งค่า กรุณาตั้งค่าใน Project Settings > Script Properties`);
  return val;
}

const REQUIRED_CONFIG_KEYS = ['SHEET_ID', 'CHANNEL_ACCESS_TOKEN', 'ADMIN_SECRET'];
const CONFIG = new Proxy({}, {
  get(_, key) {
    const k = String(key);
    return REQUIRED_CONFIG_KEYS.includes(k) ? getConfigRequired(k) : getConfig(k);
  }
});

function setupScriptProperties() {
 // Add missing defaults only. Never overwrite existing spreadsheet IDs or secrets.
 const properties=PropertiesService.getScriptProperties(),old=properties.getProperties(),defaults={TIMEZONE:'Asia/Bangkok',EXAM_TIME_MINUTES:'30',EXAM_RETAKE:'YES',EXAM_POINTS_PER_CORRECT:'10',EXAM_PASS_PERCENT:'60',EXAM_QUESTION_COUNT:'0',APP_NAME:'UnitSchool',ORG_NAME:'หน่วยทหาร',TERM_USER:'กำลังพล',TERM_LEVEL:'ยศ',TERM_POSITION:'ตำแหน่ง',TERM_COURSE:'วิชา/หลักสูตร',TERM_COIN:'เหรียญ PX',COLOR_PRIMARY:'#2e7d32',COLOR_SECONDARY:'#ffca28',RANK_DISPLAY_MODE:'self',REGISTRATION_OPEN:'YES'};
 const missing={};Object.keys(defaults).forEach(k=>{if(old[k]==null)missing[k]=defaults[k];});properties.setProperties(missing);_config=null;Logger.log('เพิ่มค่าเริ่มต้นที่ยังไม่มีแล้ว โปรดตั้ง SHEET_ID, CHANNEL_ACCESS_TOKEN, LINE_LOGIN_CHANNEL_ID และ ADMIN_SECRET เอง');
}

function handleGetConfig() { return {status:'ok',config:getSystemSettings()}; }

function getSpreadsheet() { return SpreadsheetApp.openById(CONFIG.SHEET_ID); }
function getSheet(name, headers) {
  const ss = getSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setBackground('#1a237e').setFontColor('#ffffff').setFontWeight('bold');
      sheet.setFrozenRows(1);
    }
  }
  if (name === 'Members' && sheet.getLastColumn() < HEADERS.Members.length) sheet.getRange(1,9,1,2).setValues([['Unit','CoursesJSON']]);
  return sheet;
}

const HEADERS = {
  Members: ['UserId','DisplayName','Rank','FullName','Nickname','Position','RegisteredAt','PictureUrl','Unit','CoursesJSON'],
  Questions: ['QuestionId','QuestionText','ChoiceA','ChoiceB','ChoiceC','ChoiceD','CorrectAnswer','Category','Active'],
  Scores: ['ScoreId','UserId','FullName','Rank','Position','TotalScore','MaxScore','Percentage','ExamDate','Answers', 'Subject'],
  AdminLog: ['UserId','Action','Timestamp'],
  GameScores: ['UserId','FullName','Rank','Position','PrizeIndex','PrizeText','Timestamp'],
  SurvivalScores: ['UserId','FullName','Rank','Position','MaxStreak','Timestamp'],
  CodebreakerScores: ['UserId','FullName','Rank','Position','DefusedCount','Timestamp'],
  FlashcardScores: ['UserId','FullName','Rank','Position','Score','Timestamp'],
  Duels: ['DuelId','ChallengerId','ChallengerName','TargetId','TargetName','Questions','ChallengerScore','ChallengerTime','TargetScore','TargetTime','Status','Timestamp'],
  Library: ['MaterialId','Title','Type','Url','Category','Active','Timestamp'],
  Rewards: ['RewardId', 'Name', 'Description', 'Price', 'Stock', 'ImageUrl', 'Active', 'Timestamp'],
  Redemptions: ['RedeemId', 'UserId', 'FullName', 'RewardId', 'RewardName', 'Price', 'Status', 'Timestamp'],
  Transactions: ['TxId', 'UserId', 'Type', 'Amount', 'Note', 'Timestamp'],
  LiveState: ['StateJSON', 'Timestamp'],
  LiveAnswers: ['UserId', 'FullName', 'QIndex', 'Answer', 'TimeTaken', 'IsCorrect', 'Score', 'Timestamp'],
  LiveParticipants: ['UserId', 'FullName', 'Timestamp'],
  UserQuests: ['UserId', 'DateString', 'ProgressJSON', 'ClaimedJSON']
};

// [FIX] เอา cache ในหน่วยความจำ (_cache ตัวแปรระดับบนสุด) ออก — Apps Script อาจนำ instance
// เดิมมาใช้ซ้ำข้ามคำขอ (warm instance) ทำให้ _cache ของ instance หนึ่งค้างอยู่ได้นานเกินคาด
// และ clearCache() ที่ทำงานบน instance อื่น (เช่น ตอนนำเข้าข้อสอบ) ไม่มีทางล้าง _cache ของ
// instance เดิมได้เลย ผลคือบางคำขอ (เช่น เปิดห้องสอบสด) เห็นข้อมูลเก่าค้าง ทั้งที่หน้าแอดมิน
// เห็นข้อมูลใหม่ถูกต้อง (เพราะบังเอิญไปอ่านจาก CacheService/Sheet สดคนละ instance)
// ใช้ CacheService (แชร์ข้าม instance และถูก clearCache() ล้างได้จริงเสมอ) เป็นแหล่งเดียวแทน
function sheetData(name) {
  const scriptCache = CacheService.getScriptCache();
  const cacheKey = 'DB_SHEET_' + name;
  const cachedData = scriptCache.get(cacheKey);

  if (cachedData) {
    try {
      return JSON.parse(cachedData);
    } catch(e) {}
  }

  const data = getSheet(name, HEADERS[name]).getDataRange().getValues();

  try {
    const jsonStr = JSON.stringify(data);
    if (jsonStr.length < 90000) {
      scriptCache.put(cacheKey, jsonStr, 600);
    }
  } catch(e) {}

  return data;
}

// 🚀 [อัปเกรดประสิทธิภาพ]: ล้าง Cache เฉพาะเมื่อมีการบันทึก/แก้ไขข้อมูลเท่านั้น
function clearCache(name) {
  const scriptCache = CacheService.getScriptCache();
  if (name) {
    scriptCache.remove('DB_SHEET_' + name);
  } else {
    const keysToRemove = Object.keys(HEADERS).map(k => 'DB_SHEET_' + k);
    scriptCache.removeAll(keysToRemove);
  }
}

// =================================================================================
// 🌐 HTTP HANDLERS (GET / POST)
// =================================================================================
function doGet(e) { return secureDoGet(e); }

function doPost(e) { return secureDoPost(e); }

function jsonResp(obj) { return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON); }

// =================================================================================
// 💰 TRANSACTIONS & PX STORE
// =================================================================================
function addTransaction(userId,type,amount,note,txId) { return secureAddTransaction(userId,type,amount,note,txId); }

function getUserBalance(userId) { return secureBalance(userId); }

function handleGetStoreData(e) {
  const userId = e.parameter.userId;
  const balance = getUserBalance(userId);

  const rSheet = getSheet('Rewards', HEADERS.Rewards);
  if (rSheet.getLastRow() <= 1) {
    rSheet.appendRow(['RW001', 'กาแฟ Amazon 1 แก้ว', 'แลกฟรีที่ PX', 500, 10, 'https://cdn-icons-png.flaticon.com/512/3173/3173551.png', 'YES', new Date()]);
    clearCache('Rewards');
  }

  const rRows = sheetData('Rewards');
  const rewards = [];
  for(let i=1; i<rRows.length; i++) {
    if(rRows[i][6] === 'YES' && Number(rRows[i][4]) > 0) {
      rewards.push({ id: rRows[i][0], name: rRows[i][1], desc: rRows[i][2], price: Number(rRows[i][3]), stock: Number(rRows[i][4]), image: rRows[i][5] });
    }
  }

  const hRows = sheetData('Redemptions');
  const history = [];
  for(let i=1; i<hRows.length; i++) {
    if(String(hRows[i][1]) === String(userId)) {
      history.push({ id: hRows[i][0], rewardName: hRows[i][4], price: hRows[i][5], status: hRows[i][6], timestamp: hRows[i][7] });
    }
  }
  return { status:'ok', balance, rewards, history: history.reverse() };
}

function handleRedeemReward(data) { return secureRedeem(data); }

function handleLiveJoinRoom(data) { return secureLiveJoin(data); }

function handleLiveGetState(e) { return secureLiveState(e); }

function handleLiveHostAction(data) { return secureLiveHost(data); }

function handleLiveSubmitAnswer(data) { return secureLiveAnswer(data); }

const QUEST_DEFS = {
  'exam': { title: '📝 ทดสอบวิชาใดก็ได้', target: 1, reward: 50 },
  'minigame': { title: '🎮 เล่นมินิเกม (โหมดใดก็ได้)', target: 1, reward: 30 },
  'duel': { title: '⚔️ ท้าประลอง', target: 1, reward: 40 }
};

function isSameDay(value,today) { if(value instanceof Date)return Utilities.formatDate(value,CONFIG.TIMEZONE,'yyyy-MM-dd')===today;const text=String(value).replace(/^'/,'').trim();if(text===today)return true;if(/^\d{4}-\d{2}-\d{2}T/.test(text))return Utilities.formatDate(new Date(text),CONFIG.TIMEZONE,'yyyy-MM-dd')===today;return false; }

function logQuestAction(userId, actionType, amount = 1) {
  const sheet = getSheet('UserQuests', HEADERS.UserQuests);
  const rows = sheet.getDataRange().getValues();
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');

  let rowIndex = -1;
  let progress = {}, claimed = {};

  for(let i=1; i<rows.length; i++) {
    if(String(rows[i][0]) === String(userId) && isSameDay(rows[i][1], today)) {
      rowIndex = i + 1;
      try { progress = JSON.parse(rows[i][2] || '{}'); } catch(e){}
      try { claimed = JSON.parse(rows[i][3] || '{}'); } catch(e){}
      break;
    }
  }

  progress[actionType] = (progress[actionType] || 0) + amount;

  if(rowIndex > -1) {
    sheet.getRange(rowIndex, 3).setValue(JSON.stringify(progress));
  } else {
    sheet.appendRow([userId, today, JSON.stringify(progress), JSON.stringify(claimed)]);
  }
  clearCache('UserQuests');
}

function handleGetQuests(e) {
  const userId = e.parameter.userId;
  const today = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd');
  const rows = sheetData('UserQuests');

  let progress = {}, claimed = {};
  for(let i=1; i<rows.length; i++) {
    if(String(rows[i][0]) === String(userId) && isSameDay(rows[i][1], today)) {
      try { progress = JSON.parse(rows[i][2] || '{}'); } catch(err){}
      try { claimed = JSON.parse(rows[i][3] || '{}'); } catch(err){}
      break;
    }
  }

  const quests = Object.keys(QUEST_DEFS).map(k => {
     const def = QUEST_DEFS[k];
     const current = progress[k] || 0;
     return {
       id: k, title: def.title, target: def.target, reward: def.reward,
       current: Math.min(current, def.target),
       isCompleted: current >= def.target,
       isClaimed: !!claimed[k]
     };
  });

  return { status: 'ok', quests, balance: getUserBalance(userId) };
}

function handleClaimQuest(data) { return secureClaimQuest(data); }

function handleSubmitExam(data) { return secureSubmitExam(data); }

function handleSubmitGameScore(data) { return gameDispatch(Object.assign({},data,{action:'submit_game_score'})); }

function handleGetGameLeaderboard(e) { return getLeaderboardGeneral('GameScores', r => ({ prizeIndex: Number(r[4]), prizeText: String(r[5]) }), (a,b) => b.prizeIndex - a.prizeIndex); }

function handleSubmitSurvivalScore(data) { return gameDispatch(Object.assign({},data,{action:'submit_survival_score'})); }

function handleGetSurvivalLeaderboard(e) { return getLeaderboardGeneral('SurvivalScores', r => ({ streak: Number(r[4]) }), (a,b) => b.streak - a.streak); }

function handleSubmitCodebreakerScore(data) { return gameDispatch(Object.assign({},data,{action:'submit_codebreaker_score'})); }

function handleGetCodebreakerLeaderboard(e) { return getLeaderboardGeneral('CodebreakerScores', r => ({ defusedCount: Number(r[4]) }), (a,b) => b.defusedCount - a.defusedCount); }

// จำนวนการ์ดต่อรอบ (ต้องตรงกับ deck ใน liff-flashcard.html ที่ใช้ .slice(0, 10))
const FLASHCARD_DECK_SIZE = 10;
const FLASHCARD_COIN_PER_CARD = 2;
// แต้มสูงสุดที่เป็นไปได้จริง = ผลรวมของ (10 + คอมโบ*2) เมื่อปัดขวาครบทุกใบ
const FLASHCARD_MAX_SCORE = (function() {
  let s = 0;
  for (let i = 1; i <= FLASHCARD_DECK_SIZE; i++) s += 10 + (i * 2);
  return s;
})();

// [FIX] ให้เหรียญตาม "จำนวนการ์ดที่ทบทวน" แทนการอิงแต้มที่ผู้เล่นตัดสินเอง
// เดิมใช้ score*2 แต่ score มาจากการที่ผู้เล่นปัดขวาเองล้วนๆ ไม่มีการตรวจความรู้ใดๆ
// ทำให้ปัดขวารวดโดยไม่อ่านอะไรเลยได้ 420 PX ซึ่งมากกว่าสอบเต็ม 30 ข้อ (300 PX)
// แฟลชการ์ดเป็นเครื่องมือ "ทบทวน" จึงให้รางวัลกับการทบทวนจบรอบ ไม่ใช่การเคลมว่าจำได้
function handleSubmitFlashcardScore(data) { return gameDispatch(Object.assign({},data,{action:'submit_flashcard_score'})); }

function handleGetFlashcardLeaderboard(e) { return getLeaderboardGeneral('FlashcardScores', r => ({ score: Number(r[4]) }), (a,b) => b.score - a.score); }

// =================================================================================
// ⚔️ DUEL & LIBRARY HANDLERS
// =================================================================================
function handleGetDuelInbox(e) {
  const userId = e.parameter.userId; const rows = sheetData('Duels'); const duels = [];
  for(let i=1; i<rows.length; i++) {
    if(String(rows[i][1]) === String(userId) || String(rows[i][3]) === String(userId)) {
      duels.push({ duelId: String(rows[i][0]), cId: String(rows[i][1]), cName: String(rows[i][2]), tId: String(rows[i][3]), tName: String(rows[i][4]), cScore: rows[i][6], cTime: rows[i][7], tScore: rows[i][8], tTime: rows[i][9], status: String(rows[i][10]), timestamp: String(rows[i][11]) });
    }
  }
  const members = getMembersData().filter(m => String(m.userId) !== String(userId));
  return { status:'ok', duels: duels.reverse(), members };
}

function handleGetDuelData(e) { return gameDispatch(Object.assign({},e.parameter,{action:'get_duel_data'})); }

function handleCreateDuel(data) { return gameDispatch(Object.assign({},data,{action:'create_duel'})); }

function handleSubmitDuel(data) { return gameDispatch(Object.assign({},data,{action:'submit_duel'})); }

function handleGetLibraryData(e) {
  const rows = sheetData('Library'); const materials = [];
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][5]).toUpperCase() === 'YES') { materials.push({ id: String(rows[i][0]), title: String(rows[i][1]), type: String(rows[i][2]), url: String(rows[i][3]), category: String(rows[i][4]) }); }
  }
  return { status: 'ok', materials };
}

// =================================================================================
// 📊 GET DATA HELPERS
// =================================================================================
function handleGetSubjects(e) {
 const userId=e.parameter.userId,config=getSystemSettings(),member=findMember(userId),count={};availableSubjects(userId).forEach(q=>{const c=q.category || 'ทั่วไป';count[c]=(count[c] || 0)+1;});
 const scores=getScoresData().filter(r=>String(r.userId)===userId),subjects=Object.keys(count).map(name=>({name,count:count[name],bestScore:scores.find(r=>r.subject===name) || null}));
 return {status:'ok',member,subjects,scores,config,examRetake:config.examRetake,examTimeMinutes:config.examTimeMinutes,completedSubjects:config.examRetake?[]:scores.map(r=>r.subject)};
}

function handleGetQuestions(e) { return {status:'ok',questions:availableSubjects(e.parameter.userId).filter(q=>!e.parameter.subject || (q.category || 'ทั่วไป')===e.parameter.subject).map(publicQuestion),member:findMember(e.parameter.userId),config:getSystemSettings()}; }

function handleGetLeaderboard(e) { let rows=getLeaderboardData(Math.min(100,Number(e.parameter.top) || 50));if(getSystemSettings().rankDisplayMode!=='public')rows=rows.filter(r=>r.userId===e.parameter.userId);return {status:'ok',leaderboard:rows}; }

function handleGetMyScore(e) {const userId=e.parameter.userId;return {status:'ok',member:findMember(userId),score:findLatestScore(userId),rank:getUserRank(userId),scores:getScoresData().filter(r=>String(r.userId)===userId),config:getSystemSettings()};}

function getMemberInfo(userId) { return { status:'ok', member: findMember(userId) }; }

// =================================================================================
// 👑 ADMIN HELPERS
// =================================================================================
function handleAdminLogin(data) { return secureAdminLogin(data); }

function handleAdminData(e) {
  requireAdmin(e.parameter);

  const redRows = sheetData('Redemptions'); const redemptions = [];
  for(let i=1; i<redRows.length; i++) {
    redemptions.push({ id: redRows[i][0], userId: redRows[i][1], userName: redRows[i][2], rewardName: redRows[i][4], price: redRows[i][5], status: redRows[i][6], timestamp: redRows[i][7] });
  }

  const rewRows = sheetData('Rewards'); const rewards = [];
  for(let i=1; i<rewRows.length; i++) {
    rewards.push({ id: rewRows[i][0], name: rewRows[i][1], desc: rewRows[i][2], price: rewRows[i][3], stock: rewRows[i][4], image: rewRows[i][5], active: rewRows[i][6] });
  }

  return { status:'ok', members: getMembersData(), scores: getScoresData(), leaderboard: getLeaderboardData(999), questions: getQuestionsData(), library: getLibraryAdminData(), stats: getStats(), settings: getSystemSettings(), config:getSystemSettings(), redemptions: redemptions.reverse(), rewards: rewards };
}

function handleSaveSettings(data) { return saveSystemSettings(data); }

function handleSaveQuestion(data) { return secureSaveQuestion(data); }

function handleDeleteQuestion(data) {
  requireAdmin(data);
  const s = getSheet('Questions', HEADERS.Questions);
  const rows = s.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]) === String(data.questionId)) { s.deleteRow(i + 1); clearCache('Questions'); return { status:'ok', message:'ลบสำเร็จ' }; }
  }
  return { status:'error', message:'ไม่พบข้อสอบ' };
}

function handleToggleSubjectActive(data) {
  requireAdmin(data);
  const s = getSheet('Questions', HEADERS.Questions);
  const rows = s.getDataRange().getValues();
  const targetStatus = data.activeStatus;
  const subject = data.subject;
  let updated = false;

  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][7] || 'ทั่วไป') === subject) {
      s.getRange(i+1, 9).setValue(targetStatus);
      updated = true;
    }
  }
  if (updated) {
    clearCache('Questions');
    return { status:'ok', message:`เปลี่ยนสถานะวิชา ${subject} เป็น ${targetStatus === 'YES' ? 'เปิด' : 'ปิด'} สำเร็จ` };
  }
  return { status:'error', message:'ไม่พบข้อสอบในวิชานี้' };
}

function handleImportQuestions(data) { return secureImportQuestions(data); }

function handleSaveLibrary(data) { return secureSaveLibrary(data); }

function handleDeleteLibrary(data) {
  requireAdmin(data);
  const s = getSheet('Library', HEADERS.Library);
  const rows = s.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]) === String(data.id)) { s.deleteRow(i + 1); clearCache('Library'); return { status:'ok', message:'ลบสำเร็จ' }; }
  }
  return { status:'error', message:'ไม่พบข้อมูล' };
}

function handleSaveReward(data) { return secureSaveReward(data); }

function handleDeleteReward(data) {
  requireAdmin(data);
  const s = getSheet('Rewards', HEADERS.Rewards);
  const rows = s.getDataRange().getValues();
  for (let i = rows.length - 1; i >= 1; i--) {
    if (String(rows[i][0]) === String(data.id)) { s.deleteRow(i + 1); clearCache('Rewards'); return { status:'ok', message:'ลบสำเร็จ' }; }
  }
  return { status:'error', message:'ไม่พบข้อมูล' };
}

function handleUpdateRedemption(data) { return secureUpdateRedemption(data); }

function handleResetExam(data) {
  requireAdmin(data);
  const s = getSheet('Scores', HEADERS.Scores);
  if (data.userId) {
    const rows = s.getDataRange().getValues();
    for (let i = rows.length - 1; i >= 1; i--) if (String(rows[i][1]) === String(data.userId)) s.deleteRow(i + 1);
  } else {
    if (s.getLastRow() > 1) s.deleteRows(2, s.getLastRow() - 1);
  }
  clearCache('Scores'); return { status:'ok', message:'รีเซ็ตสำเร็จ' };
}

// =================================================================================
// 📊 GENERAL HELPERS
// =================================================================================
function saveScoreGeneral(sheetName, headers, userId, compareColIdx, newVals, compareVal) {
  const member = findMember(userId);
  if (!member) return { status:'error', message:'ไม่พบผู้ใช้' };
  const sheet = getSheet(sheetName, headers);
  const rows = sheet.getDataRange().getValues();
  const now = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  let found = false;
  for (let i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(userId)) {
      found = true;
      if (compareVal > Number(rows[i][compareColIdx])) {
        sheet.getRange(i+1, compareColIdx+1, 1, newVals.length + 1).setValues([[...newVals, now]]);
      }
      break;
    }
  }
  if (!found) sheet.appendRow([userId, member.fullName, member.rank, member.position, ...newVals, now]);
  clearCache(sheetName);
  return { status:'ok' };
}

function getLeaderboardGeneral(sheetName, extraMapFn, sortFn) { return secureGameLeaderboard(sheetName, extraMapFn, sortFn); }

function findMember(userId) { const row=sheetData('Members').slice(1).find(r=>String(r[0])===String(userId));return row?memberFromRow(row):null; }

function findLatestScore(userId) { return getLeaderboardData(9999).find(e => e.userId === String(userId)) || null; }
function getActiveQuestions() { return sheetData('Questions').slice(1).filter(r => String(r[8]).toUpperCase() === 'YES').map(r => ({ questionId: String(r[0]), questionText: String(r[1]), choiceA: String(r[2]), choiceB: String(r[3]), choiceC: String(r[4]), choiceD: String(r[5]), correctAnswer: String(r[6]), category: String(r[7]) })); }
function getLeaderboardData(top) { return secureLeaderboardData(top); }

function getUserRank(userId) { const b = getLeaderboardData(9999), idx = b.findIndex(e => e.userId === String(userId)); return { rank: idx !== -1 ? idx + 1 : 0, total: b.length }; }
function getMembersData() { return sheetData('Members').slice(1).filter(r=>r[0]).map(memberFromRow); }

function getScoresData() { return sheetData('Scores').slice(1).filter(r=>r[1]).map(r=>({ userId:r[1], fullName:r[2], rank:r[3], position:r[4], totalScore:r[5], maxScore:r[6], percentage:r[7], examDate:r[8], subject:r[10]||'ทั่วไป' })); }
function getQuestionsData() { return sheetData('Questions').slice(1).filter(r=>r[0]).map(r=>({ questionId:r[0], questionText:r[1], choiceA:r[2], choiceB:r[3], choiceC:r[4], choiceD:r[5], correctAnswer:r[6], category:r[7], active:r[8] })); }
function getLibraryAdminData() { return sheetData('Library').slice(1).filter(r=>r[0]).map(r=>({ id:r[0], title:r[1], type:r[2], url:r[3], category:r[4], active:r[5] })); }
function checkAdminStatus(userId) { return { status:'ok', isAdmin: false, message: 'กรุณา login ผ่านรหัสผ่าน' }; }
function getStats() {
  const m = getMembersData(), s = getScoresData(), q = getQuestionsData().filter(x=>x.active==='YES');
  const eIds = new Set(s.map(x=>String(x.userId))); const lb = getLeaderboardData(9999);
  return { totalMembers: m.length, totalExamed: eIds.size, notExamed: m.length - eIds.size, totalQuestions: q.length, avgScore: lb.length ? (lb.reduce((sum, r)=>sum+r.percentage,0)/lb.length).toFixed(1) : 0 };
}

// =================================================================================
// 📱 LINE BOT & WEBHOOKS
// =================================================================================
function handleLineEvent(event) {
  try {
    if (event.type === 'follow') return handleFollow(event);
    if (event.type === 'message' && event.message.type === 'text') return handleTextMessage(event);
    if (event.type === 'postback') return handlePostback(event);
  } catch(err) { Logger.log(err.message); }
}

function handleFollow(event) {
  const p = getLineProfile(event.source.userId);
  replyMessage(event.replyToken, [{ type: 'text', text: `🎖️ ยินดีต้อนรับ ${p ? p.displayName : CONFIG.TERM_USER} สู่ ${CONFIG.APP_NAME}\n\nกรุณากด "ลงทะเบียน" ด้านล่างเพื่อรายงานตัวครับ 👇`, quickReply: getQuickReplies() }]);
}

function handleTextMessage(event) { return secureTextMessage(event); }

function handlePostback(event) {
  let a = event.postback.data;
  if (a && a.includes('action=')) {
    const parts = a.split('&');
    const actionPart = parts.find(p => p.startsWith('action='));
    if (actionPart) {
      const splitted = actionPart.split('=');
      if (splitted.length >= 2) a = splitted[1];
    }
  }
  event.message = { text: a || '' };
  handleTextMessage(event);
}

// [FIX] เพิ่มเมนู LIFF ที่ขาดไป (เกมเศรษฐี, เอาชีวิตรอด, แฟลชการ์ด, ห้องสอบสด)
// หมายเหตุ: LIFF_ADMIN_URL และ LIFF_LIVE_HOST_URL ไม่ใส่ในเมนูนี้โดยตั้งใจ — เป็นเครื่องมือสำหรับ
// ผู้ดูแล/ครูฝึกเท่านั้น เข้าถึงผ่านการพิมพ์คำสั่ง "admin"/"แอดมิน" และ "เปิดห้องเรียน"/"host" แทน
// (LINE Quick Reply จำกัดสูงสุด 13 รายการ — รายการด้านล่างมี 12 รายการ)
function getQuickReplies() { return secureQuickReplies(); }

function sendPrompt(event, text) { replyMessage(event.replyToken, [{ type: 'text', text: text, quickReply: getQuickReplies() }]); }
function sendCheckPrompt(event, userId, text) { if (!findMember(userId)) return sendPrompt(event, `⚠️ ${CONFIG.TERM_USER}โปรดรายงานตัว (ลงทะเบียน) ก่อนเข้าใช้งานครับ`); sendPrompt(event, text); }
function sendMainMenu(event, userId) { const m = findMember(userId); sendPrompt(event, `🎖️ เมนูหลัก ${CONFIG.APP_NAME}\nยินดีต้อนรับ ${m ? m.fullName : CONFIG.TERM_USER}\n\n${m ? '✅ สถานะ: รายงานตัวแล้ว' : '⚠️ ยังไม่ได้รายงานตัว'}`); }

function sendMyScore(event, userId) {
  const m = findMember(userId);
  if (!m) return sendPrompt(event, '⚠️ ยังไม่ได้ลงทะเบียน');
  const score = findLatestScore(userId);
  if (!score) return sendPrompt(event, '📋 ยังไม่มีผลสอบ');
  const rankData = getUserRank(userId);
  const pct = Math.round(score.percentage);
  const grade = pct >= 80 ? 'ดีเยี่ยม 🌟' : pct >= 60 ? 'ผ่าน ✅' : 'ต้องพยายาม ⚠️';
  sendPrompt(event, `📊 คะแนนสะสม: ${m.fullName}\n✅ ${score.totalScore}/${score.maxScore} (${pct}%)\n🏆 อันดับ: ${rankData.rank}/${rankData.total}\n🎯 เกณฑ์: ${grade}\n🪙 เหรียญที่มี: ${getUserBalance(userId)}`);
}

function sendLeaderboard(event, userId) {
  const board = getLeaderboardData(10);
  if(!board.length) return sendPrompt(event, 'ยังไม่มีข้อมูล');
  let text = `🏆 TOP 10\n\n` + board.map((e,i) => `${i===0?'🥇':i===1?'🥈':i===2?'🥉':i+1+'.'} ${e.fullName} ${e.userId===userId?'(คุณ)':''}\n👉 ${e.totalScore} คะแนน (${Math.round(e.percentage)}%)`).join('\n\n');
  sendPrompt(event, text);
}

function handleLiffRegister(data) { return secureRegister(data); }

function getLineProfile(userId) {
  try {
    const res = UrlFetchApp.fetch(`https://api.line.me/v2/bot/profile/${userId}`, { headers:{ 'Authorization': 'Bearer ' + CONFIG.CHANNEL_ACCESS_TOKEN }, muteHttpExceptions: true });
    if (res.getResponseCode() === 200) return JSON.parse(res.getContentText());
  } catch(e) {} return null;
}

function replyMessage(replyToken, messages) {
  messages = messages.map(message => { const item=Object.assign({},message); if(item.quickReply && (!Array.isArray(item.quickReply.items) || !item.quickReply.items.length))delete item.quickReply;return item; });
  try {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/message/reply', { method:'post', muteHttpExceptions:true, headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+CONFIG.CHANNEL_ACCESS_TOKEN }, payload: JSON.stringify({ replyToken, messages }) });
  } catch(e) {}
}

function pushMessage(userId, messages) {
  messages = messages.map(message => { const item=Object.assign({},message); if(item.quickReply && (!Array.isArray(item.quickReply.items) || !item.quickReply.items.length))delete item.quickReply;return item; });
  try {
    UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', { method:'post', muteHttpExceptions:true, headers:{ 'Content-Type':'application/json', 'Authorization':'Bearer '+CONFIG.CHANNEL_ACCESS_TOKEN }, payload: JSON.stringify({ to: userId, messages }) });
  } catch(e) {}
}
