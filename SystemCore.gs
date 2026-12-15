// UnitSchool military edition. User requests must pass apiDispatch authentication.
const SYSTEM_VERSION = '2.0.0';
const MILITARY_RANKS = ['พล.อ.','พล.ท.','พล.ต.','พ.อ.','พ.ท.','พ.ต.','ร.อ.','ร.ท.','ร.ต.','ว่าที่ ร.ต.','จ.ส.อ.','จ.ส.ท.','จ.ส.ต.','ส.อ.','ส.ท.','ส.ต.','พลฯ'];
const MENU_KEYS = ['register','exam','library','game','survival','codebreaker','flashcard','duel','store','live','liveHost','quests','admin','rank'];
let _requestUserId = '';
let _requestAdmin = false;
function safeText(value, max) { return String(value == null ? '' : value).trim().slice(0, max || 500); }
function sheetText(value, max) { const s = safeText(value,max); return /^[=+@\-]/.test(s) ? "'" + s : s; }
function newId(prefix) { return (prefix || '') + Utilities.getUuid().replace(/-/g,''); }
function jsonValue(value, fallback) { try { const result=JSON.parse(value);return result==null?fallback:result; } catch (_) { return fallback; } }
function safeUrl(value) { const s = safeText(value,2000); return /^https:\/\/[^\s<>"']+$/i.test(s) ? s : ''; }
function numberIn(value, min, max, label) { const n = Number(value); if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) throw new Error(label + ' ไม่ถูกต้อง'); return n; }
function withScriptLock(fn) { const lock=LockService.getScriptLock(); lock.waitLock(20000); try { return fn(); } finally { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } } }
function listSetting(value, max) { if (!Array.isArray(value) || value.length > (max || 100)) throw new Error('รายการตั้งค่าไม่ถูกต้อง'); return [...new Set(value.map(v=>safeText(v,100)).filter(Boolean))]; }
function getSystemSettings() {
 const p=PropertiesService.getScriptProperties().getProperties();
 const flags={}; const saved=jsonValue(p.MENU_FLAGS || '{}',{});
 MENU_KEYS.forEach(k=>flags[k]=saved[k] !== false);
 return {version:SYSTEM_VERSION, appName:p.APP_NAME || 'UnitSchool',orgName:p.ORG_NAME || 'หน่วยทหาร',logoUrl:safeUrl(p.LOGO_URL),
 colorPrimary:/^#[0-9a-f]{6}$/i.test(p.COLOR_PRIMARY || '') ? p.COLOR_PRIMARY : '#2e7d32',colorSecondary:/^#[0-9a-f]{6}$/i.test(p.COLOR_SECONDARY || '') ? p.COLOR_SECONDARY : '#ffca28',
 termUser:p.TERM_USER || 'กำลังพล',termLevel:p.TERM_LEVEL || 'ยศ',termPosition:p.TERM_POSITION || 'ตำแหน่ง',termCourse:p.TERM_COURSE || 'วิชา/หลักสูตร',termCoin:p.TERM_COIN || 'เหรียญ PX',
 registrationOpen:p.REGISTRATION_OPEN !== 'NO',rankOptions:jsonValue(p.RANK_OPTIONS || 'null',null) || MILITARY_RANKS,
 unitOptions:jsonValue(p.UNIT_OPTIONS || '[]',[]),courseOptions:jsonValue(p.COURSE_OPTIONS || '[]',[]),
 examQuestionCount:Number(p.EXAM_QUESTION_COUNT) || 0,examTimeMinutes:Number(p.EXAM_TIME_MINUTES) || 30,examPassPercent:p.EXAM_PASS_PERCENT == null ? 60 : Number(p.EXAM_PASS_PERCENT),
 examRetake:p.EXAM_RETAKE !== 'NO',examPointsPerCorrect:p.EXAM_POINTS_PER_CORRECT == null ? 10 : Number(p.EXAM_POINTS_PER_CORRECT),
 rankDisplayMode:p.RANK_DISPLAY_MODE === 'public' ? 'public' : 'self',scoreMode:'highest',coinMode:'improvement',menuFlags:flags};
}
function saveSystemSettings(data) {
 requireAdmin(data);
 return withScriptLock(()=>{
  const old=getSystemSettings(),next=Object.assign({},old,data.settings || data);
  const props={};
  const fields={appName:'APP_NAME',orgName:'ORG_NAME',termUser:'TERM_USER',termLevel:'TERM_LEVEL',termPosition:'TERM_POSITION',termCourse:'TERM_COURSE',termCoin:'TERM_COIN'};
  Object.keys(fields).forEach(k=>{props[fields[k]]=safeText(next[k],100);if(!props[fields[k]]) throw new Error('กรุณาระบุ '+k);});
  ['colorPrimary','colorSecondary'].forEach(k=>{if(!/^#[0-9a-f]{6}$/i.test(next[k]))throw new Error('สีไม่ถูกต้อง');});
  if(next.logoUrl && !safeUrl(next.logoUrl))throw new Error('ตราหน่วยต้องเป็น HTTPS URL');
  props.LOGO_URL=safeUrl(next.logoUrl);props.COLOR_PRIMARY=next.colorPrimary;props.COLOR_SECONDARY=next.colorSecondary;
  ['registrationOpen','examRetake'].forEach(k=>{if(typeof next[k]!=='boolean')throw new Error('ค่าการเปิดปิดไม่ถูกต้อง');});
  props.REGISTRATION_OPEN=next.registrationOpen?'YES':'NO';props.EXAM_RETAKE=next.examRetake?'YES':'NO';
  props.EXAM_TIME_MINUTES=String(numberIn(next.examTimeMinutes,1,180,'เวลาสอบ'));
  props.EXAM_QUESTION_COUNT=String(numberIn(next.examQuestionCount,0,200,'จำนวนข้อ'));
  props.EXAM_PASS_PERCENT=String(numberIn(next.examPassPercent,0,100,'เกณฑ์ผ่าน'));
  props.EXAM_POINTS_PER_CORRECT=String(numberIn(next.examPointsPerCorrect,0,1000,'เหรียญต่อข้อ'));
  if(!['self','public'].includes(next.rankDisplayMode))throw new Error('รูปแบบอันดับไม่ถูกต้อง');props.RANK_DISPLAY_MODE=next.rankDisplayMode;
  props.RANK_OPTIONS=JSON.stringify(listSetting(next.rankOptions,100));if(JSON.parse(props.RANK_OPTIONS).length===0)throw new Error('ต้องมียศอย่างน้อยหนึ่งรายการ');
  props.UNIT_OPTIONS=JSON.stringify(listSetting(next.unitOptions,200));props.COURSE_OPTIONS=JSON.stringify(listSetting(next.courseOptions,200));
  if(!next.menuFlags || Array.isArray(next.menuFlags))throw new Error('เมนูไม่ถูกต้อง');
  const flags={};MENU_KEYS.forEach(k=>{const value=next.menuFlags[k] == null ? old.menuFlags[k] : next.menuFlags[k];if(typeof value!=='boolean')throw new Error('เมนูไม่ถูกต้อง');flags[k]=value;});
  // Settings and administrative access remain available even when their public buttons are hidden.
  props.MENU_FLAGS=JSON.stringify(flags);PropertiesService.getScriptProperties().setProperties(props);_config=null;
  return {status:'ok',message:'บันทึกการตั้งค่าสำเร็จ',settings:getSystemSettings(),config:getSystemSettings()};
 });
}
function digestKey(value) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,String(value)).map(b=>('0'+((b+256)%256).toString(16)).slice(-2)).join(''); }
function verifyLineIdentity(token) {
 if(typeof token!=='string' || token.length>10000 || token.length<20)throw new Error('AUTH_REQUIRED: กรุณาเข้าสู่ระบบ LINE ใหม่');
 const channel=getConfigRequired('LINE_LOGIN_CHANNEL_ID');
 const cache=CacheService.getScriptCache(),key='AUTH_'+digestKey(channel+':'+token);let profile=jsonValue(cache.get(key),null);
 if(profile && profile.exp*1000>Date.now())return profile;
 const response=UrlFetchApp.fetch('https://api.line.me/oauth2/v2.1/verify',{method:'post',payload:{id_token:token,client_id:channel},muteHttpExceptions:true});
 if(response.getResponseCode()!==200)throw new Error('AUTH_REQUIRED: LINE token หมดอายุหรือไม่ถูกต้อง');
 profile=jsonValue(response.getContentText(),{});
 if(String(profile.aud)!==channel || profile.iss!=='https://access.line.me' || !/^U[a-f0-9]{32}$/i.test(profile.sub || '') || !Number.isFinite(profile.exp) || profile.exp*1000<=Date.now())throw new Error('AUTH_REQUIRED: ยืนยันตัวตนไม่สำเร็จ');
 const verified={sub:profile.sub,name:safeText(profile.name,100),picture:safeUrl(profile.picture),exp:profile.exp};cache.put(key,JSON.stringify(verified),Math.max(1,Math.min(60,Math.floor(profile.exp-Date.now()/1000))));return verified;
}
function adminSession(token) { if(typeof token!=='string' || token.length<32)return null;const value=jsonValue(CacheService.getScriptCache().get('ADMIN_'+digestKey(token)),null);return value && value.expires>Date.now()?value:null; }
function requireAdmin(data) { if(!data || !adminSession(data.adminToken))throw new Error('ADMIN_AUTH_REQUIRED: กรุณาเข้าสู่ระบบผู้ดูแลใหม่'); }
function secureAdminLogin(data) {
 return withScriptLock(()=>{
  const cache=CacheService.getScriptCache(),key='ADMIN_LOGIN_WINDOW',entry=jsonValue(cache.get(key),{count:0,until:Date.now()+300000});
  if(entry.until<Date.now()){entry.count=0;entry.until=Date.now()+300000;}
  if(entry.count>=10)throw new Error('ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอ 5 นาที');
  entry.count++;cache.put(key,JSON.stringify(entry),300);
  const expected=getConfigRequired('ADMIN_SECRET');
  if(expected.length<12 || /^(admin1234|CHANGE_ME|YOUR_)/i.test(expected))throw new Error('กรุณาตั้ง ADMIN_SECRET ที่คาดเดายากอย่างน้อย 12 ตัวอักษรใน Script Properties');
  if(typeof data.secret!=='string' || digestKey(data.secret)!==digestKey(expected))return {status:'error',message:'รหัสผู้ดูแลไม่ถูกต้อง'};
  const token=newId('')+newId(''),expires=Date.now()+3600000;
  cache.put('ADMIN_'+digestKey(token),JSON.stringify({expires}),3600);cache.remove(key);
  getSheet('AdminLog',HEADERS.AdminLog).appendRow(['admin','login',new Date().toISOString()]);
  return {status:'ok',token,expiresAt:expires};
 });
}
function featureFor(action) {
 if(['begin_game','check_game_answer','get_game_hint','get_game_questions','review_flashcard','reveal_flashcard','finish_game'].includes(action))return ''; // Round mode is checked using its server-owned state.
 const map={liff_register:'register',get_member:'register',get_subjects:'exam',get_questions:'exam',start_exam:'exam',submit_exam:'exam',get_my_score:'exam',get_leaderboard:'rank',get_library_data:'library',get_store_data:'store',redeem_reward:'store',get_quests:'quests',claim_quest:'quests',live_join_room:'live',live_submit_answer:'live',live_get_state:'live',get_duel_inbox:'duel',get_duel_data:'duel',create_duel:'duel',submit_duel:'duel'};
 if(map[action])return map[action];
 for(const mode of ['game','survival','codebreaker','flashcard'])if(action.includes(mode))return mode;
 return '';
}
function apiDispatch(input) {
 if(!input || typeof input!=='object' || Array.isArray(input))throw new Error('คำขอไม่ถูกต้อง');
 const data=Object.assign({},input);delete data._auth;delete data._admin;
 _requestAdmin=false;_requestUserId='';const action=String(data.action || '');
 if(action==='get_config')return handleGetConfig();
 if(action==='admin_login')return secureAdminLogin(data);
 const adminActions=['admin_data','save_settings','save_question','delete_question','toggle_subject_active','import_questions','reset_exam','save_library','delete_library','save_reward','delete_reward','update_redemption','live_host_action'];
 const isHost=action==='live_get_state' && (data.isHost==='true' || data.isHost===true);
 if(adminActions.includes(action) || isHost){requireAdmin(data);_requestAdmin=true;}
 else {
  const profile=verifyLineIdentity(data.idToken);
  if(data.userId && String(data.userId)!==profile.sub)throw new Error('FORBIDDEN: ไม่สามารถใช้บัญชีผู้อื่น');
  data.userId=profile.sub;data._profile=profile;_requestUserId=profile.sub;
 }
 const feature=featureFor(action),settings=getSystemSettings();
 if(feature && !settings.menuFlags[feature] && !_requestAdmin && action!=='get_member')throw new Error('FEATURE_DISABLED: เมนูนี้ปิดใช้งานชั่วคราว');
 if(action==='begin_game' && !settings.menuFlags[data.mode || data.game])throw new Error('FEATURE_DISABLED: เมนูนี้ปิดใช้งานชั่วคราว');
 if(['check_game_answer','get_game_hint','review_flashcard','reveal_flashcard','flashcard_reveal','flashcard_review','finish_game'].includes(action) && typeof gameDispatch==='function')return gameDispatch(data);
 if(['begin_game','get_game_questions','submit_game_score','submit_survival_score','submit_codebreaker_score','submit_flashcard_score','create_duel','submit_duel','get_duel_data','get_duel_inbox'].includes(action)){
  if(typeof gameDispatch!=='function')throw new Error('กรุณาเพิ่มไฟล์ GameSecurity.gs');return gameDispatch(data);
 }
 const e={parameter:data};
 const routes={liff_register:()=>handleLiffRegister(data),get_subjects:()=>handleGetSubjects(e),get_questions:()=>handleGetQuestions(e),start_exam:()=>startExam(data),submit_exam:()=>handleSubmitExam(data),get_leaderboard:()=>handleGetLeaderboard(e),get_my_score:()=>handleGetMyScore(e),get_member:()=>getMemberInfo(data.userId),
 admin_data:()=>handleAdminData(e),save_settings:()=>handleSaveSettings(data),save_question:()=>handleSaveQuestion(data),delete_question:()=>handleDeleteQuestion(data),toggle_subject_active:()=>handleToggleSubjectActive(data),import_questions:()=>handleImportQuestions(data),reset_exam:()=>handleResetExam(data),
 get_library_data:()=>handleGetLibraryData(e),save_library:()=>handleSaveLibrary(data),delete_library:()=>handleDeleteLibrary(data),get_store_data:()=>handleGetStoreData(e),redeem_reward:()=>handleRedeemReward(data),save_reward:()=>handleSaveReward(data),delete_reward:()=>handleDeleteReward(data),update_redemption:()=>handleUpdateRedemption(data),
 get_quests:()=>handleGetQuests(e),claim_quest:()=>handleClaimQuest(data),live_get_state:()=>handleLiveGetState(e),live_host_action:()=>handleLiveHostAction(data),live_join_room:()=>handleLiveJoinRoom(data),live_submit_answer:()=>handleLiveSubmitAnswer(data),get_duel_inbox:()=>handleGetDuelInbox(e),
 get_game_leaderboard:()=>handleGetGameLeaderboard(e),get_survival_leaderboard:()=>handleGetSurvivalLeaderboard(e),get_codebreaker_leaderboard:()=>handleGetCodebreakerLeaderboard(e),get_flashcard_leaderboard:()=>handleGetFlashcardLeaderboard(e)};
 if(!Object.prototype.hasOwnProperty.call(routes,action))throw new Error('ไม่รู้จักคำสั่ง');
 const lockedAdmin=['save_question','delete_question','toggle_subject_active','import_questions','reset_exam','save_library','delete_library','save_reward','delete_reward'];
 return lockedAdmin.includes(action)?withScriptLock(()=>routes[action]()):routes[action]();
}
function secureDoGet(e) { if(e && e.parameter && e.parameter.action==='get_config')return jsonResp(handleGetConfig());return jsonResp({status:'error',message:'กรุณาใช้ POST สำหรับข้อมูลที่ต้องยืนยันตัวตน'}); }
function secureDoPost(e) {
 try {const contents=e && e.postData && e.postData.contents;if(!contents || contents.length>500000)throw new Error('ข้อมูลคำขอไม่ถูกต้อง');const data=JSON.parse(contents);
  if(data.events)return jsonResp(relayWebhook(data));
  return jsonResp(apiDispatch(data));
 } catch(err){Logger.log('API error: '+String(err.message).slice(0,200));return jsonResp({status:'error',message:err.message || 'เกิดข้อผิดพลาด'});}
}
function relayWebhook(data) {
 const secret=getConfig('WEBHOOK_RELAY_TOKEN');if(!secret || typeof data.webhookRelayToken!=='string' || digestKey(secret)!==digestKey(data.webhookRelayToken))throw new Error('Webhook ต้องผ่าน relay ที่ตรวจ X-Line-Signature ก่อน');
 if(!Array.isArray(data.events) || data.events.length>100)throw new Error('Webhook ไม่ถูกต้อง');
 const cache=CacheService.getScriptCache();data.events.forEach(event=>{const id=event.webhookEventId;if(!id)return;const key='evt_'+digestKey(id);if(cache.get(key))return;handleLineEvent(event);cache.put(key,'1',3600);});return {status:'ok'};
}
function memberFromRow(r) { return {userId:String(r[0]),displayName:String(r[1] || ''),rank:String(r[2] || ''),fullName:String(r[3] || ''),nickname:String(r[4] || ''),position:String(r[5] || ''),registeredAt:String(r[6] || ''),pictureUrl:safeUrl(r[7]),unit:String(r[8] || ''),courses:jsonValue(r[9] || '[]',[])}; }
function secureRegister(data) {
 return withScriptLock(()=>{
  const settings=getSystemSettings(),sheet=getSheet('Members',HEADERS.Members),rows=sheet.getDataRange().getValues();const index=rows.findIndex((r,i)=>i>0 && String(r[0])===data.userId);
  if(index<0 && !settings.registrationOpen)throw new Error('ปิดรับลงทะเบียนชั่วคราว');
  const name=safeText(data.fullName,100),rank=safeText(data.rank,30),unit=safeText(data.unit,100),courses=listSetting(data.courses || [],100);
  if(!name || !settings.rankOptions.includes(rank))throw new Error('กรุณาระบุชื่อและเลือกยศ');
  if(settings.unitOptions.length && !settings.unitOptions.includes(unit))throw new Error('กรุณาเลือกสังกัดจากรายการ');
  if(courses.some(c=>!settings.courseOptions.includes(c)))throw new Error('หลักสูตรไม่อยู่ในรายการ');
  const profile=data._profile || {},now=new Date().toISOString();
  const row=[data.userId,sheetText(profile.name || data.displayName,100),sheetText(rank,30),sheetText(name,100),sheetText(data.nickname,50),sheetText(data.position,150),index<0?now:rows[index][6],safeUrl(profile.picture || data.pictureUrl),sheetText(unit,100),JSON.stringify(courses)];
  if(index>=0)sheet.getRange(index+1,1,1,row.length).setValues([row]);else sheet.appendRow(row);clearCache('Members');return {status:'ok',message:'บันทึกประวัติกำลังพลสำเร็จ',member:memberFromRow(row)};
 });
}
function availableSubjects(userId) { const settings=getSystemSettings(),member=findMember(userId);if(!member)throw new Error('กรุณาลงทะเบียนก่อน');const selected=member.courses || [];return getActiveQuestions().filter(q=>(!settings.courseOptions.length || settings.courseOptions.includes(q.category || 'ทั่วไป')) && (!selected.length || selected.includes(q.category || 'ทั่วไป'))); }
function publicQuestion(q) {return {questionId:q.questionId,questionText:q.questionText,category:q.category || 'ทั่วไป',choices:{A:q.choiceA,B:q.choiceB,C:q.choiceC,D:q.choiceD}};}
const ATTEMPT_HEADERS=['AttemptId','UserId','Subject','SnapshotJSON','StartedAt','Deadline','Status','ResultJSON'];
function startExam(data) {
 return withScriptLock(()=>{
  const settings=getSystemSettings(),userId=data.userId,subject=safeText(data.subject,100) || 'ทั่วไป';const member=findMember(userId);if(!member)throw new Error('กรุณาลงทะเบียนก่อน');
  const previous=getSheet('Scores',HEADERS.Scores).getDataRange().getValues().slice(1).filter(r=>String(r[1])===userId && String(r[10] || 'ทั่วไป')===subject);
  if(previous.length && !settings.examRetake)throw new Error('ปิดการสอบซ้ำในวิชานี้');
  const sheet=getSheet('ExamAttempts',ATTEMPT_HEADERS),rows=sheet.getDataRange().getValues();
  for(let i=rows.length-1;i>0;i--){const r=rows[i];if(r[1]===userId && r[2]===subject && r[6]==='OPEN' && Number(r[5])>Date.now()){const snapshot=jsonValue(r[3],{});return {status:'ok',attemptId:r[0],questions:snapshot.questions.map(publicQuestion),member,startedAt:Number(r[4]),deadline:Number(r[5]),examTimeMinutes:snapshot.minutes};}}
  let qs=availableSubjects(userId).filter(q=>(q.category || 'ทั่วไป')===subject);if(!qs.length)throw new Error('ไม่พบข้อสอบวิชานี้');
  for(let i=qs.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[qs[i],qs[j]]=[qs[j],qs[i]];}qs=qs.slice(0,settings.examQuestionCount || qs.length);
  const id=newId('EX'),startedAt=Date.now(),deadline=startedAt+settings.examTimeMinutes*60000,snapshot={questions:qs,minutes:settings.examTimeMinutes,points:settings.examPointsPerCorrect,passPercent:settings.examPassPercent};
  const serialized=JSON.stringify(snapshot);if(serialized.length>45000)throw new Error('ข้อสอบชุดนี้ยาวเกินไป กรุณาลดจำนวนข้อต่อครั้ง');
  sheet.appendRow([id,userId,subject,serialized,startedAt,deadline,'OPEN','']);
  return {status:'ok',attemptId:id,questions:qs.map(publicQuestion),member,startedAt,deadline,examTimeMinutes:settings.examTimeMinutes};
 });
}
function secureSubmitExam(data) {
 return withScriptLock(()=>{
  if(!data.answers || typeof data.answers!=='object' || Array.isArray(data.answers))throw new Error('ข้อมูลคำตอบไม่ถูกต้อง');
  const attempts=getSheet('ExamAttempts',ATTEMPT_HEADERS),ar=attempts.getDataRange().getValues(),ai=ar.findIndex((r,i)=>i>0 && r[0]===data.attemptId && r[1]===data.userId);if(ai<0)throw new Error('ไม่พบรอบสอบ กรุณาเริ่มสอบใหม่');
  const attempt=ar[ai],snapshot=jsonValue(attempt[3],{}),subject=attempt[2],member=findMember(data.userId);if(!member)throw new Error('ไม่พบกำลังพล');
  if(attempt[6]==='COMPLETED')return Object.assign({},jsonValue(attempt[7],{}),{replayed:true,earnedPoints:0});
  if(!['OPEN','GRADED'].includes(attempt[6]))throw new Error('รอบสอบนี้ปิดแล้ว');
  // A short grace allows automatic timeout submission; it never changes the stored deadline.
  if(Date.now()>Number(attempt[5])+15000 && attempt[6]==='OPEN')throw new Error('หมดเวลาสอบ กรุณาเริ่มรอบใหม่');
  const scores=getSheet('Scores',HEADERS.Scores),rows=scores.getDataRange().getValues(),old=rows.slice(1).filter(r=>String(r[1])===data.userId && String(r[10] || 'ทั่วไป')===subject);
  let result=jsonValue(attempt[7],null);
  if(!result){const results=snapshot.questions.map(q=>{const answer=safeText(data.answers[q.questionId],1).toUpperCase(),correct=String(q.correctAnswer).toUpperCase();return {qid:q.questionId,userAnswer:answer,correct,isCorrect:/^[ABCD]$/.test(answer) && answer===correct};});
   const total=results.filter(q=>q.isCorrect).length,max=results.length,prior=old.reduce((n,r)=>Math.max(n,Number(r[5]) || 0),0),pct=Math.round(total/max*100);
   const base=old.reduce((n,r)=>Math.max(n,Number(r[5]) || 0),0);
   const credits=getSheet('ExamCredits',['UserId','Subject','HighestCorrect']).getDataRange().getValues().slice(1).filter(r=>r[0]===data.userId && r[1]===subject).reduce((n,r)=>Math.max(n,Number(r[2]) || 0),base);
   result={status:'ok',attemptId:attempt[0],subject,totalScore:total,maxScore:max,percentage:pct,passed:pct>=snapshot.passPercent,passPercent:snapshot.passPercent,results,earnedPoints:Math.max(0,total-credits)*snapshot.points,_creditFrom:credits,_creditTo:Math.max(credits,total),_points:snapshot.points,previousBest:prior};
   attempts.getRange(ai+1,7,1,2).setValues([['GRADED',JSON.stringify(result)]]);
  }
  const best=old.reduce((value,r)=>!value || Number(r[7])>Number(value[7]) || (Number(r[7])===Number(value[7]) && Number(r[5])>Number(value[5]))?r:value,null);
  if(!best || result.percentage>Number(best[7]) || (result.percentage===Number(best[7]) && result.totalScore>Number(best[5]))){
   const row=[newId('SC'),data.userId,member.fullName,member.rank,member.position,result.totalScore,result.maxScore,result.percentage,new Date().toISOString(),JSON.stringify(result.results),subject];
   const indexes=rows.map((r,i)=>i>0 && String(r[1])===data.userId && String(r[10] || 'ทั่วไป')===subject?i+1:0).filter(Boolean);
   if(indexes.length){scores.getRange(indexes[0],1,1,row.length).setValues([row]);for(let i=indexes.length-1;i>0;i--)scores.deleteRow(indexes[i]);}else scores.appendRow(row);clearCache('Scores');
  }
  for(let n=result._creditFrom+1;n<=result._creditTo;n++)if(result._points>0)addTransaction(data.userId,'EARN',result._points,'สอบวิชา: '+subject,'EXAM_'+digestKey(data.userId+':'+subject)+':'+n);
  const credits=getSheet('ExamCredits',['UserId','Subject','HighestCorrect']),cr=credits.getDataRange().getValues(),ci=cr.findIndex((r,i)=>i>0 && r[0]===data.userId && r[1]===subject);
  if(ci<0)credits.appendRow([data.userId,subject,result._creditTo]);else credits.getRange(ci+1,3).setValue(Math.max(Number(cr[ci][2]) || 0,result._creditTo));
  const rank=getUserRank(data.userId);result.rank=rank.rank;result.total=rank.total;
  const stored=getScoresData().find(r=>String(r.userId)===data.userId && r.subject===subject);result.bestScore=stored?Number(stored.totalScore):result.totalScore;result.highestScore=result.bestScore;
  delete result._creditFrom;delete result._creditTo;delete result._points;
  logQuestAction(data.userId,'exam');attempts.getRange(ai+1,7,1,2).setValues([['COMPLETED',JSON.stringify(result)]]);return result;
 });
}
function secureAddTransaction(userId,type,amount,note,txId) {
 const value=Number(amount);if(!userId || !['EARN','SPEND'].includes(type) || !Number.isFinite(value) || value<=0 || !Number.isInteger(value))throw new Error('ธุรกรรมไม่ถูกต้อง');
 const sheet=getSheet('Transactions',HEADERS.Transactions),id=txId || newId('TX');if(txId && sheet.getDataRange().getValues().slice(1).some(r=>r[0]===id))return false;
 sheet.appendRow([id,userId,type,value,sheetText(note,300),new Date().toISOString()]);clearCache('Transactions');CacheService.getScriptCache().remove('BAL_'+userId);return true;
}
function secureBalance(userId) { let value=0;getSheet('Transactions',HEADERS.Transactions).getDataRange().getValues().slice(1).forEach(r=>{const n=Number(r[3]);if(String(r[1])===String(userId) && Number.isFinite(n) && n>0)value+=r[2]==='EARN'?n:r[2]==='SPEND'?-n:0;});return value; }
function secureQuickReplies() {
 const settings=getSystemSettings();const rows=[['register','ลงทะเบียน','LIFF_REGISTER_URL'],['exam','แบบทดสอบ','LIFF_EXAM_URL'],['library','คลังความรู้','LIFF_LIBRARY_URL'],['game','เกมเศรษฐี','LIFF_GAME_URL'],['survival','เอาชีวิตรอด','LIFF_SURVIVAL_URL'],['codebreaker','กู้ระเบิด','LIFF_CODEBREAKER_URL'],['flashcard','ทบทวนความรู้','LIFF_FLASHCARD_URL'],['duel','ประลองความรู้','LIFF_DUEL_URL'],['store','ร้านสวัสดิการ','LIFF_STORE_URL'],['live','ห้องทดสอบสด','LIFF_LIVE_URL'],['quests','ภารกิจประจำวัน','LIFF_QUESTS_URL'],['liveHost','ควบคุมสอบสด','LIFF_LIVE_HOST_URL'],['admin','ผู้ดูแลระบบ','LIFF_ADMIN_URL']];
 // LINE supports at most 13 quick replies. Rank is available through the text command.
 return {items:rows.filter(r=>settings.menuFlags[r[0]] && safeUrl(getConfig(r[2]))).map(r=>({type:'action',action:{type:'uri',label:r[1],uri:getConfig(r[2])}}))};
}
function secureRedeem(data) {
 return withScriptLock(()=>{
  const member=findMember(data.userId);if(!member)throw new Error('กรุณาลงทะเบียนก่อน');
  ensureStockSettled();
  const sheet=getSheet('Rewards',HEADERS.Rewards),rows=sheet.getDataRange().getValues(),i=rows.findIndex((r,n)=>n>0 && String(r[0])===String(data.rewardId));
  if(i<0 || String(rows[i][6]).toUpperCase()!=='YES')throw new Error('ไม่พบรางวัลที่เปิดให้แลก');
  const price=numberIn(rows[i][3],0,10000000,'ราคา'),stock=numberIn(rows[i][4],0,1000000,'จำนวนคงเหลือ');if(stock<1)throw new Error('รางวัลหมดแล้ว');
  const request=safeText(data.requestId,100),redId=request?'RD_'+digestKey(data.userId+':'+request):newId('RD');
  const red=getSheet('Redemptions',HEADERS.Redemptions),existing=red.getDataRange().getValues().find((r,n)=>n>0 && r[0]===redId);
  if(existing){if(existing[6]==='FAILED')throw new Error('รายการก่อนหน้าไม่สำเร็จ กรุณาสร้างคำขอใหม่');return {status:'ok',message:'รายการนี้บันทึกแล้ว',newBalance:getUserBalance(data.userId),replayed:true};}
  const balance=getUserBalance(data.userId);if(balance<price)throw new Error('เหรียญไม่เพียงพอ');
  // Reserve first; any ordinary write failure rolls the stock back. Ledger key prevents duplicate debit.
  sheet.getRange(i+1,5).setValue(stock-1);
  try {red.appendRow([redId,data.userId,member.fullName,rows[i][0],rows[i][1],price,'PENDING',new Date().toISOString()]);
   if(price>0)addTransaction(data.userId,'SPEND',price,'แลกรางวัล: '+rows[i][1],redId+':debit');
  } catch(error){sheet.getRange(i+1,5).setValue(stock);const failed=red.getDataRange().getValues().findIndex((r,n)=>n>0 && r[0]===redId);if(failed>0)red.getRange(failed+1,7).setValue('FAILED');if(price>0 && getSheet('Transactions',HEADERS.Transactions).getDataRange().getValues().some(r=>r[0]===redId+':debit'))addTransaction(data.userId,'EARN',price,'คืนเหรียญรายการไม่สำเร็จ',redId+':rollback');clearCache('Rewards');clearCache('Redemptions');throw error;}
  clearCache('Rewards');clearCache('Redemptions');return {status:'ok',message:'ส่งคำขอแลกรางวัลแล้ว รอผู้ดูแลอนุมัติ',newBalance:getUserBalance(data.userId)};
 });
}
function ensureStockSettled() { const pending=getSheet('StockReturns',['RedeemId','RewardId','TargetStock','Applied']).getDataRange().getValues().slice(1).some(r=>r[0] && r[3]!=='YES');if(pending)throw new Error('มีรายการคืนสต็อกค้าง กรุณาให้ผู้ดูแลดำเนินการรายการเดิมอีกครั้ง'); }
function secureUpdateRedemption(data) {
 requireAdmin(data);if(!['APPROVED','REJECTED'].includes(data.status))throw new Error('สถานะไม่ถูกต้อง');
 return withScriptLock(()=>{
  const sheet=getSheet('Redemptions',HEADERS.Redemptions),rows=sheet.getDataRange().getValues(),i=rows.findIndex((r,n)=>n>0 && String(r[0])===String(data.id));if(i<0)throw new Error('ไม่พบคำขอ');
  if(rows[i][6]===data.status)return {status:'ok',message:'ดำเนินการแล้ว',replayed:true};if(rows[i][6]!=='PENDING')throw new Error('รายการนี้ดำเนินการแล้ว');
  if(data.status==='REJECTED'){
   const price=numberIn(rows[i][5],0,10000000,'ราคา'),rewards=getSheet('Rewards',HEADERS.Rewards),rr=rewards.getDataRange().getValues(),ri=rr.findIndex((r,n)=>n>0 && String(r[0])===String(rows[i][3]));
   if(price>0)addTransaction(String(rows[i][1]),'EARN',price,'คืนเหรียญคำขอที่ปฏิเสธ',String(rows[i][0])+':refund');
   // Refund stock once using a separate operation marker before the terminal status.
   const journal=getSheet('StockReturns',['RedeemId','RewardId','TargetStock','Applied']),jr=journal.getDataRange().getValues();let ji=jr.findIndex((r,n)=>n>0 && r[0]===rows[i][0]);
   if(ri>0 && ji<0){const target=numberIn(rr[ri][4],0,1000000,'จำนวนคงเหลือ')+1;journal.appendRow([rows[i][0],rows[i][3],target,'PENDING']);ji=journal.getLastRow()-1;rewards.getRange(ri+1,5).setValue(target);journal.getRange(ji+1,4).setValue('YES');}
   else if(ri>0 && ji>0 && jr[ji][3]!=='YES'){rewards.getRange(ri+1,5).setValue(Number(jr[ji][2]));journal.getRange(ji+1,4).setValue('YES');}
   clearCache('Rewards');
  }
  sheet.getRange(i+1,7).setValue(data.status);clearCache('Redemptions');return {status:'ok',message:'ดำเนินการสำเร็จ'};
 });
}
function readLiveState() {return jsonValue(getSheet('LiveState',HEADERS.LiveState).getRange(2,1).getValue(),null);}
function writeLiveState(state) {getSheet('LiveState',HEADERS.LiveState).getRange(2,1,1,2).setValues([[state?JSON.stringify(state):'',new Date().toISOString()]]);CacheService.getScriptCache().remove('SysLiveState');}
function secureLiveHost(data) {
 requireAdmin(data);return withScriptLock(()=>{
  if(data.command==='END'){writeLiveState(null);return {status:'ok'};}
  let state=readLiveState();
  if(data.command==='START'){
   const subject=safeText(data.subject,100) || 'ทั่วไป',qs=getActiveQuestions().filter(q=>(q.category || 'ทั่วไป')===subject).sort(()=>Math.random()-.5).slice(0,10);if(!qs.length)throw new Error('ไม่พบข้อสอบวิชานี้');
   state={roomId:newId('LIVE'),status:'LOBBY',subject,currentQIndex:0,questions:qs.map(q=>Object.assign({},q,{choices:{A:q.choiceA,B:q.choiceB,C:q.choiceC,D:q.choiceD},shuffledKeys:['A','B','C','D'].filter(k=>q['choice'+k]).sort(()=>Math.random()-.5)}))};
   ['LiveAnswers','LiveParticipants'].forEach(name=>{const sheet=getSheet(name,HEADERS[name]);if(sheet.getLastRow()>1)sheet.getRange(2,1,sheet.getLastRow()-1,HEADERS[name].length).clearContent();clearCache(name);});
  }else if(data.command==='UPDATE'){
   if(!state)throw new Error('ไม่พบห้องสอบ');const statuses=['LOBBY','QUESTION','REVEAL','LEADERBOARD','RESULT','FINISHED','END'];if(!statuses.includes(data.status))throw new Error('สถานะห้องไม่ถูกต้อง');
   const qi=data.qIndex==null?state.currentQIndex:numberIn(data.qIndex,0,state.questions.length-1,'ข้อสอบ');
   if(data.status==='QUESTION' && (state.status!=='QUESTION' || qi!==state.currentQIndex)){state.questionStartedAt=Date.now();state.questionDeadline=Date.now()+20000;}
   state.status=data.status;state.currentQIndex=qi;
  }else throw new Error('คำสั่งห้องสอบไม่ถูกต้อง');
  writeLiveState(state);return {status:'ok',state};
 });
}
function secureLiveState(e) {
 const state=readLiveState();if(!state)return {status:'error',message:'ห้องสอบยังไม่เปิด'};
 if(e.parameter.isHost==='true' || e.parameter.isHost===true){requireAdmin(e.parameter);const answers=sheetData('LiveAnswers').slice(1).filter(r=>r[0]).map(r=>({userId:String(r[0]),fullName:String(r[1]),qIndex:Number(r[2]),answer:String(r[3]),timeTaken:Number(r[4]),isCorrect:r[5],score:Number(r[6])}));const participants=sheetData('LiveParticipants').slice(1).filter(r=>r[0]).map(r=>({userId:String(r[0]),fullName:String(r[1])}));return {status:'ok',state,answers,participants,players:participants};}
 const safe={status:state.status,subject:state.subject,currentQIndex:state.currentQIndex,totalQ:state.questions.length,roomId:state.roomId,questionStartedAt:state.questionStartedAt,questionDeadline:state.questionDeadline};
 const q=state.questions[state.currentQIndex];if(q && ['QUESTION','REVEAL'].includes(state.status))safe.question={questionId:q.questionId,questionText:q.questionText,choices:q.choices,shuffledKeys:q.shuffledKeys,correctAnswer:state.status==='REVEAL'?q.correctAnswer:null};
 return {status:'ok',state:safe};
}
function secureLiveJoin(data) {return withScriptLock(()=>{const m=findMember(data.userId),state=readLiveState();if(!m || !state || state.roomId!==data.roomId)throw new Error('ไม่พบกำลังพลหรือห้องสอบเปลี่ยนแล้ว');const sheet=getSheet('LiveParticipants',HEADERS.LiveParticipants);if(!sheet.getDataRange().getValues().slice(1).some(r=>String(r[0])===data.userId))sheet.appendRow([data.userId,m.fullName,new Date().toISOString()]);clearCache('LiveParticipants');return {status:'ok'};});}
function secureLiveAnswer(data) {
 return withScriptLock(()=>{
  const m=findMember(data.userId),state=readLiveState();if(!m || !state || state.roomId!==data.roomId)throw new Error('ห้องสอบเปลี่ยนแล้ว');
  const qi=Number(data.qIndex);if(state.status!=='QUESTION' || !Number.isInteger(qi) || qi!==state.currentQIndex || Date.now()>state.questionDeadline || !state.questionStartedAt)throw new Error('หมดเวลาตอบ');
  if(!getSheet('LiveParticipants',HEADERS.LiveParticipants).getDataRange().getValues().slice(1).some(r=>String(r[0])===data.userId))throw new Error('กรุณาเข้าห้องก่อน');
  const q=state.questions[qi],answer=safeText(data.answer,1).toUpperCase();if(!q || !Object.prototype.hasOwnProperty.call(q.choices,answer) || !q.choices[answer])throw new Error('คำตอบไม่ถูกต้อง');
  const sheet=getSheet('LiveAnswers',HEADERS.LiveAnswers),rows=sheet.getDataRange().getValues();if(rows.slice(1).some(r=>String(r[0])===data.userId && Number(r[2])===qi))throw new Error('ตอบข้อนี้แล้ว');
  const elapsed=Math.max(0,Math.min(20000,Date.now()-state.questionStartedAt)),correct=answer===q.correctAnswer,score=correct?Math.floor(500+500*(1-elapsed/20000)):0;
  if(correct)addTransaction(data.userId,'EARN',5,'ตอบถูกในห้องทดสอบสด','LIVE_'+state.roomId+':'+qi+':'+data.userId);
  sheet.appendRow([data.userId,m.fullName,qi,answer,elapsed,correct,score,new Date().toISOString()]);clearCache('LiveAnswers');return {status:'ok',isCorrect:correct,score};
 });
}
