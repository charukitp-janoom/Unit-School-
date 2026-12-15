function validatedQuestion(data) {
 const question=safeText(data.questionText,10000),choices={};for(const k of ['A','B','C','D'])choices[k]=safeText(data['choice'+k],5000);
 const answer=safeText(data.correctAnswer,1).toUpperCase();if(!question || !/^[ABCD]$/.test(answer) || !choices[answer] || Object.keys(choices).filter(k=>choices[k]).length<2)throw new Error('กรุณาระบุคำถาม ตัวเลือกอย่างน้อย 2 ข้อ และเฉลยที่มีตัวเลือก');
 return [sheetText(question,10000),...['A','B','C','D'].map(k=>sheetText(choices[k],5000)),answer,sheetText(data.category || 'ทั่วไป',100)];
}
function secureSaveQuestion(data) {
 requireAdmin(data);const values=validatedQuestion(data),sheet=getSheet('Questions',HEADERS.Questions),rows=sheet.getDataRange().getValues();
 if(data.questionId){const i=rows.findIndex((r,n)=>n>0 && String(r[0])===String(data.questionId));if(i<0)throw new Error('ไม่พบข้อสอบที่จะแก้ไข');sheet.getRange(i+1,2,1,7).setValues([values]);clearCache('Questions');return {status:'ok',message:'อัปเดตข้อสอบแล้ว'};}
 const id=newId('Q');sheet.appendRow([id,...values,'YES']);clearCache('Questions');return {status:'ok',message:'เพิ่มข้อสอบแล้ว',questionId:id};
}
function secureImportQuestions(data) {
 requireAdmin(data);if(!Array.isArray(data.questions) || !data.questions.length || data.questions.length>500)throw new Error('นำเข้าได้ครั้งละ 1–500 ข้อ');
 const values=data.questions.map(q=>validatedQuestion({questionText:q.q,choiceA:q.a,choiceB:q.b,choiceC:q.c,choiceD:q.d,correctAnswer:q.ans,category:q.cat}));
 const sheet=getSheet('Questions',HEADERS.Questions),existing=sheet.getDataRange().getValues().slice(1);const key=r=>JSON.stringify(r.slice(0,5).map(v=>String(v).normalize('NFKC').replace(/\s+/g,' ').trim()));
 const seen=new Set(existing.map(r=>key(r.slice(1,8))));let skipped=0;const rows=[];
 values.forEach(v=>{const k=key(v);if(seen.has(k)){skipped++;return;}seen.add(k);rows.push([newId('Q'),...v,'YES']);});
 if(rows.length)sheet.getRange(sheet.getLastRow()+1,1,rows.length,9).setValues(rows);clearCache('Questions');return {status:'ok',imported:rows.length,skipped,message:'นำเข้า '+rows.length+' ข้อ ข้ามข้อซ้ำ '+skipped+' ข้อ'};
}
function secureSaveLibrary(data) {
 requireAdmin(data);const title=safeText(data.title,300),url=safeUrl(data.url),type=safeText(data.type,30);if(!title || !url)throw new Error('กรุณาระบุชื่อสื่อและ HTTPS URL');
 const values=[sheetText(title,300),sheetText(type,30),url,sheetText(data.category || 'ทั่วไป',100),data.active==='NO'?'NO':'YES'];
 const sheet=getSheet('Library',HEADERS.Library),rows=sheet.getDataRange().getValues();if(data.id){const i=rows.findIndex((r,n)=>n>0 && r[0]===data.id);if(i<0)throw new Error('ไม่พบสื่อ');sheet.getRange(i+1,2,1,5).setValues([values]);}else sheet.appendRow([newId('L'),...values,new Date().toISOString()]);clearCache('Library');return {status:'ok',message:'บันทึกสื่อแล้ว'};
}
function secureSaveReward(data) {
 requireAdmin(data);ensureStockSettled();const price=numberIn(data.price,0,10000000,'ราคา'),stock=numberIn(data.stock,0,1000000,'จำนวนรางวัล'),name=safeText(data.name,200);if(!name)throw new Error('กรุณาระบุชื่อรางวัล');if(data.image && !safeUrl(data.image))throw new Error('URL รูปรางวัลต้องเป็น HTTPS');
 const values=[sheetText(name,200),sheetText(data.desc,1000),price,stock,safeUrl(data.image),data.active==='NO'?'NO':'YES'];const sheet=getSheet('Rewards',HEADERS.Rewards),rows=sheet.getDataRange().getValues();let id=data.id;
 if(id){const i=rows.findIndex((r,n)=>n>0 && r[0]===id);if(i<0)throw new Error('ไม่พบรางวัล');sheet.getRange(i+1,2,1,6).setValues([values]);}else{id=newId('RW');sheet.appendRow([id,...values,new Date().toISOString()]);}clearCache('Rewards');return {status:'ok',id,message:'บันทึกรางวัลแล้ว'};
}
function secureClaimQuest(data) {
 return withScriptLock(()=>{
  if(!findMember(data.userId))throw new Error('กรุณาลงทะเบียนก่อน');const def=QUEST_DEFS[data.questId];if(!def)throw new Error('ไม่พบภารกิจ');
  const sheet=getSheet('UserQuests',HEADERS.UserQuests),rows=sheet.getDataRange().getValues(),today=Utilities.formatDate(new Date(),CONFIG.TIMEZONE,'yyyy-MM-dd'),i=rows.findIndex((r,n)=>n>0 && r[0]===data.userId && isSameDay(r[1],today));if(i<0)throw new Error('ยังไม่ได้ทำภารกิจวันนี้');
  const progress=jsonValue(rows[i][2],{}),claimed=jsonValue(rows[i][3],{});if(Number(progress[data.questId])<def.target || !Number.isFinite(Number(progress[data.questId])))throw new Error('ภารกิจยังไม่สำเร็จ');
  if(claimed[data.questId])throw new Error('รับรางวัลไปแล้ว');addTransaction(data.userId,'EARN',def.reward,'รางวัลภารกิจ '+def.title,'QUEST_'+today+':'+data.userId+':'+data.questId);
  claimed[data.questId]=true;sheet.getRange(i+1,4).setValue(JSON.stringify(claimed));clearCache('UserQuests');return {status:'ok',message:'รับรางวัลสำเร็จ',balance:getUserBalance(data.userId)};
 });
}
function secureLeaderboardData(top) {
 const best={};getScoresData().forEach(r=>{const total=Number(r.totalScore),max=Number(r.maxScore);if(!Number.isFinite(total) || !Number.isFinite(max) || max<=0 || total<0 || total>max)return;const key=String(r.userId)+'|'+r.subject,previous=best[key];if(!previous || total/max>previous.totalScore/previous.maxScore || total/max===previous.totalScore/previous.maxScore && total>previous.totalScore)best[key]={...r,totalScore:total,maxScore:max};});
 const users={};Object.keys(best).forEach(k=>{const r=best[k],id=String(r.userId);if(!users[id])users[id]={userId:id,fullName:r.fullName,rank:r.rank,position:r.position,totalScore:0,maxScore:0,examDate:r.examDate};users[id].totalScore+=r.totalScore;users[id].maxScore+=r.maxScore;users[id].percentage=users[id].totalScore/users[id].maxScore*100;});return Object.keys(users).map(k=>users[k]).sort((a,b)=>b.percentage-a.percentage || b.totalScore-a.totalScore).slice(0,Number(top)||50);
}
function secureGameLeaderboard(sheetName,extraMapFn,sortFn) {
 let entries=sheetData(sheetName).slice(1).filter(r=>r[0]).map(r=>{const member=findMember(r[0]);return {userId:String(r[0]),fullName:String(r[1]),rank:String(r[2]),position:String(r[3]),pictureUrl:member?member.pictureUrl:'',timestamp:String(r[r.length-1]),...extraMapFn(r)};});
 entries.sort((a,b)=>sortFn(a,b) || new Date(a.timestamp)-new Date(b.timestamp));if(!_requestAdmin && getSystemSettings().rankDisplayMode!=='public')entries=entries.filter(r=>r.userId===_requestUserId);return {status:'ok',leaderboard:entries.slice(0,50)};
}
function secureTextMessage(event) {
 const text=String(event.message && event.message.text || '').trim().toLowerCase(),uid=event.source.userId,settings=getSystemSettings();
 const commands=[['register',['ลงทะเบียน','register'],'LIFF_REGISTER_URL','รายงานตัว/ลงทะเบียน'],['exam',['ทำข้อสอบ','exam','สอบ'],'LIFF_EXAM_URL','แบบทดสอบความรู้'],['library',['คลังความรู้','ห้องสมุด','library'],'LIFF_LIBRARY_URL','คลังความรู้'],['game',['เกม','เกมเศรษฐี'],'LIFF_GAME_URL','เกมเศรษฐี'],['survival',['เอาชีวิตรอด','survival'],'LIFF_SURVIVAL_URL','ทบทวนเอาชีวิตรอด'],['codebreaker',['กู้ระเบิด','codebreaker'],'LIFF_CODEBREAKER_URL','เกมทบทวนกู้ระเบิด'],['flashcard',['แฟลชการ์ด','flashcard','ปัด'],'LIFF_FLASHCARD_URL','ทบทวนความรู้'],['duel',['ประลอง','duel','ท้าดวล'],'LIFF_DUEL_URL','ประลองความรู้'],['store',['ร้านค้า','px','store','แลกรางวัล'],'LIFF_STORE_URL','ร้านสวัสดิการ'],['live',['สอบสด','live','kahoot'],'LIFF_LIVE_URL','ห้องทดสอบสด'],['quests',['ภารกิจ','quest','เควส'],'LIFF_QUESTS_URL','ภารกิจประจำวัน'],['admin',['admin','แอดมิน'],'LIFF_ADMIN_URL','ผู้ดูแลระบบ'],['liveHost',['เปิดห้องเรียน','host','livehost'],'LIFF_LIVE_HOST_URL','ควบคุมการทดสอบสด']];
 const command=commands.find(c=>c[1].includes(text));if(command){if(!settings.menuFlags[command[0]])return sendPrompt(event,'เมนูนี้ปิดใช้งานชั่วคราว');const url=safeUrl(getConfig(command[2]));if(!url)return sendPrompt(event,'ผู้ดูแลยังไม่ได้ตั้งค่าเมนูนี้');if(!['register','admin','liveHost'].includes(command[0]) && !findMember(uid))return sendPrompt(event,'กรุณาลงทะเบียนกำลังพลก่อน');return sendPrompt(event,command[3]+'\n\n'+url);}
 if(['คะแนน','score','ผลสอบ'].includes(text))return sendMyScore(event,uid);
 if(['อันดับ','rank','leaderboard'].includes(text)){if(!settings.menuFlags.rank)return sendPrompt(event,'ปิดการแสดงอันดับ');if(settings.rankDisplayMode==='self')return sendMyScore(event,uid);return sendLeaderboard(event,uid);}
 return sendMainMenu(event,uid);
}
