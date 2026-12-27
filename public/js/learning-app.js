import * as API from './api.js';
import {UNITS} from './learning-units.js';
import {DEMO_BANK} from './learning-demo.js';
import {API_BASE} from './config.js';
import {identityReady,learningIdentity,getLearningCredentials,HUB_URL} from './learning-identity-client.js?v=20261117stars';

const root=document.getElementById('learning'), dialog=document.getElementById('learnDialog'), dialogBody=document.getElementById('dialogBody');
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const unit=id=>UNITS.find(u=>u.id===id)||UNITS[0];
const blank=()=>({xp:0,mastered:[],review:[],history:[]});
const emptyRewards=()=>({status:'unavailable',balance:null,available_balance:null,game_today:0,game_cap:15,day_today:0,day_cap:50,pending:0,earned:0});
let me=null, model={profile:blank(),session:null,room:null}, page='home', selected=UNITS[0].id, busy=false, connected=true, guestSession=null, hintOpen=false, roomQuery='', rooms=[], cards=[], teacherRows=[], requestError='';
let seenSignature='', loginName='', identityEpoch=0, polling=false, rewards=emptyRewards(), starToastTimer;
let apiQueue=Promise.resolve();
const reflectionDrafts=new Map();
const active=()=>guestSession||model.session;
const button=(text,action,extra='',cls='secondary')=>`<button type="button" class="${cls}" data-action="${action}" ${extra}>${text}</button>`;
const unitTitle=id=>unit(id).title;
const date=v=>v?new Date(v).toLocaleString('ko-KR',{timeZone:'Asia/Seoul',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
function status(text,error=false){const el=document.getElementById('connection');el.textContent=text;el.className=error?'status error':'status';}
function starBalance(){const value=rewards.available_balance??rewards.balance;return me?.hub&&Number.isFinite(value)?value.toLocaleString('ko-KR'):'—';}
function starNote(){if(guestSession)return '체험에서는 별을 받지 않아요.';if(!me)return '통합 로그인하면 내 별을 모아요.';if(!me.hub)return '이전 지딜 기록 · 통합 별은 지급되지 않아요.';if(rewards.status==='unavailable'&&rewards.reason==='grade')return '게임 별은 6학년 통합 계정에서 모을 수 있어요.';if(rewards.status==='unavailable')return '내 별을 확인하지 못했어요. 다시 확인해 주세요.';if(rewards.pending>0)return `별 지급 확인 중 · ${rewards.pending}건`;return `오늘 지딜 ${rewards.game_today}/${rewards.game_cap} · 전체 게임 ${rewards.day_today}/${rewards.day_cap}`;}
function starRules(){return `정답 1~5회마다 별 1개, 원정 완료 시 별 3개를 받아요. 하루에 지딜 ${rewards.game_cap??15}개, 모든 게임을 합쳐 ${rewards.day_cap??50}개까지 받을 수 있어요.`;}
function updateAccount(){document.getElementById('accountButton').textContent=me?`${me.name} · 계정`:'통합 로그인';document.querySelectorAll('[data-wallet-value]').forEach(el=>{el.textContent=starBalance();});document.querySelectorAll('[data-wallet-note]').forEach(el=>{el.textContent=starNote();});}
function showStars(earned){const el=document.getElementById('starRewardToast');if(!el||!me?.hub||!Number.isFinite(earned)||earned<=0)return;clearTimeout(starToastTimer);el.textContent=`★ +${earned} · 내 통합 별에 더했어요`;el.classList.remove('is-visible');requestAnimationFrame(()=>el.classList.add('is-visible'));starToastTimer=setTimeout(()=>el.classList.remove('is-visible'),3300);}
function resetAccount(){demosDone.clear();reflectionDrafts.clear();me=null;guestSession=null;model={profile:blank(),session:null,room:null};rewards=emptyRewards();cards=[];rooms=[];teacherRows=[];seenSignature='';clearTimeout(starToastTimer);document.getElementById('starRewardToast')?.classList.remove('is-visible');}
function sessionNote(){return guestSession?'체험 중 · 기록과 통합 별은 저장되지 않아요.':me?.hub?'통합 계정에 학습 기록을 저장해요.':me?'이전 지딜 계정에 학습 기록을 저장해요. 통합 별은 지급되지 않아요.':'로그인 없이 주제별 한 문제를 체험할 수 있어요.';}
function modal(html){dialogBody.innerHTML=html+`<div class="button-row">${button('닫기','close')}</div>`;if(!dialog.open)dialog.showModal();}
function apply(r){if(r.session?.question?.id!==model.session?.question?.id)hintOpen=false;if(r.identity)me=r.identity;if(r.profile)model.profile=r.profile;if('session'in r)model.session=r.session;if('room'in r)model.room=r.room;if(r.rooms)rooms=r.rooms;if(r.cards)cards=r.cards;if(r.rewards){rewards={...emptyRewards(),...r.rewards};showStars(rewards.earned);}updateAccount();}
function api(action,params={}){
 const epoch=identityEpoch;
 const execute=async()=>{
  if(epoch!==identityEpoch)throw Error('계정이 바뀌었어요. 다시 확인해 주세요.');
  const response=await fetch(`${API_BASE}/action`,{method:'POST',headers:{'content-type':'text/plain;charset=UTF-8'},body:JSON.stringify({type:'learning',...getLearningCredentials(API.getToken()),params:{action,...params}}),cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  if(epoch!==identityEpoch)throw Error('계정이 바뀌었어요. 다시 확인해 주세요.');
  if(!response.ok){if(response.status===401){const wasHub=!!me?.hub||!!learningIdentity.student;identityEpoch++;resetAccount();page='home';if(dialog.open)dialog.close();if(wasHub)void learningIdentity.disconnect().catch(()=>{});else if(learningIdentity.legacy)API.setToken(null);}throw Error(data.error||'서버 연결을 확인해 주세요.');}
  const r=data.result;if(!r?.ok)throw Error(r?.reason||'학습 기록을 불러오지 못했어요.');apply(r);return r;
 };
 const request=apiQueue.then(execute,execute);apiQueue=request.catch(()=>{});return request;
}

async function task(fn){if(busy)return;busy=true;requestError='';root.setAttribute('aria-busy','true');try{await fn();connected=true;status(sessionNote());}catch(e){connected=false;requestError=e.message||'연결을 확인해 주세요.';status(requestError,true);}finally{busy=false;root.removeAttribute('aria-busy');paint();}}
function go(next){if(page==='teacher'&&next!=='teacher')teacherRows=[];page=next;requestError='';paint();root.focus({preventScroll:true});if(matchMedia('(max-width: 700px)').matches) root.scrollIntoView({block:'start'});}
function head(title,description=''){return `<div class="section-heading"><div><h1>${title}</h1>${description?`<p class="muted">${description}</p>`:''}</div>${page!=='home'?button('학습 지도로','home'):''}</div>`;}
function home(){const p=model.profile,s=active();return `<section class="learn-hero"><div><span class="eyebrow">초등 5·6학년 · 과학과 AI·디지털</span><h1>오늘은 어느 지역을<br>탐구할까요?</h1><p>자료를 관찰하고, 까닭을 생각하고, 문제를 해결해요.</p><div class="button-row">${s&&['playing','complete'].includes(s.status)?button('하던 원정 이어하기','resume','','primary'):button('첫 학습 시작','unit',`data-unit="${UNITS[0].id}"`,'primary')}${button('협동 원정 찾기','rooms')}</div></div><div class="hero-art" aria-hidden="true"><img src="assets/avatars/${esc(me?.avatar||'a02')}.png" alt=""><img src="assets/monsters/koalbot/koalbot.png" alt=""></div></section><div class="learn-stats"><div class="stat"><strong>${p.mastered?.length||0}<small> / 48</small></strong><span>해결한 문제</span></div><div class="stat"><strong>${p.review?.length||0}</strong><span>다시 살펴볼 문제</span></div><div class="stat star-stat"><strong>★ <span data-wallet-value>${starBalance()}</span></strong><span>내 통합 별</span></div></div><div class="section-heading"><h2>학습 지도</h2><span class="muted">한 지역 6문제 · 시간 제한 없음</span></div><section class="unit-grid" aria-label="학습 주제">${UNITS.map((u,i)=>{const n=(p.mastered||[]).filter(id=>String(id).startsWith(u.id+'-')||String(id).startsWith(u.id+'_')).length;return `<article class="unit-card" style="--accent:${esc(u.color)}"><span class="eyebrow">${String(i+1).padStart(2,'0')} · ${i<4?'과학 탐구':'과학과 디지털'}</span><div class="unit-icon">${esc(u.icon)}</div><h3>${esc(u.title)}</h3><p>${esc(u.goal)}</p><div class="unit-progress"><progress value="${n}" max="6" aria-label="${esc(u.title)} 해결한 문제"></progress><span>${n} / 6 해결</span></div>${button('학습 시작','unit',`data-unit="${u.id}"`,'primary')}</article>`;}).join('')}</section>`;}
function introduction(){const u=unit(selected);return head(esc(u.title),esc(u.goal))+`<section class="learn-panel"><span class="eyebrow">먼저 알아보기</span><h2>이번 원정의 탐구 도구</h2><ol class="concept-list">${u.concepts.map(c=>`<li>${esc(c)}</li>`).join('')}</ol><div class="evidence"><b>학습 순서</b><p>자료 관찰 → 판단하기 → 해설 확인 → 내 말로 정리</p><p>틀리면 힌트를 보고 다시 풀어요. 읽는 동안 시간 제한이나 체력 감소는 없어요.</p></div><div class="button-row">${me?button('6문제 원정 시작','start','','primary'):button('로그인하고 기록하기','account','','primary')}${button('한 문제 체험','demo')}${me?button('이 주제로 함께하기','rooms'):''}</div></section>`;}
function map(s){const u=unit(s.unit);return `<section class="expedition-board" aria-label="원정 진행 지도"><div class="eyebrow">${esc(u.title)}</div><h2>${Math.min(s.index+1,s.total)} / ${s.total} 탐구</h2><div class="map-avatar"><img src="assets/avatars/${esc(me?.avatar||'a02')}.png" alt="내 탐사원"></div><div class="map-trail">${Array.from({length:s.total},(_,i)=>`<div class="map-node ${i<s.index?'done':i===s.index?'current':''}" ${i===s.index?'aria-current="step"':''}><span>${i<s.index?'✓':i+1}</span><small>${i<s.index?'해결':i===s.index?'탐구 중':'다음 탐구'}</small></div>`).join('')}</div><div class="map-boss"><img src="assets/bosses/${esc(u.boss)}.png" alt="지역 수호자"><span>자료와 근거로 지역을 복구해요.</span></div>${model.room?members(model.room):''}</section>`;}
function mission(){const s=active();if(!s)return head('진행 중인 원정이 없어요')+button('학습 지도 열기','home','','primary');if(['complete','finished'].includes(s.status))return result();if(s.status==='cancelled')return head('원정이 종료됐어요','새 원정을 시작할 수 있어요.')+button('학습 지도 열기','home','','primary');const q=s.question;if(!q)return head('다음 탐구를 기다리고 있어요')+button('진행 확인','refresh','','primary');const f=s.feedback;return head(guestSession?'한 문제 체험':'학습 원정',guestSession?'체험 결과는 계정 기록과 보상에 반영되지 않아요.':model.room?`협동 · ${model.room.title}`:'혼자 탐구')+`<div class="mission-layout">${map(s)}<section class="question-panel" aria-labelledby="questionTitle"><div class="question-meta"><span>${esc(q.topic||unit(s.unit).title)}</span><span>시간 제한 없음</span></div><div class="evidence"><b>관찰 자료</b><p style="white-space:pre-line">${esc(q.evidence)}</p></div><h2 id="questionTitle">${esc(q.prompt)}</h2><div class="answer-grid">${q.options.map((o,i)=>button(`<span>${i+1}</span> ${esc(o)}`,'answer',`data-choice="${i}" ${f?.correct||s.acknowledged?'disabled':''}`,`answer ${f?.correct&&o===f.answer?'correct':''}`)).join('')}</div>${f?.correct?`<div class="feedback success" role="status"><b>${f.firstTry?'스스로 해결했어요':'다시 생각해 해결했어요'}</b><p>${esc(f.explanation)}</p></div>${s.acknowledged?'<p class="status" role="status">동료가 해설을 확인하고 있어요. 모두 확인하면 함께 이동해요.</p>':button(s.index===s.total-1?'해설 확인 · 결과 보기':'해설 확인 · 다음 탐구','next','','primary')}`:`${f?.correct===false?`<div class="feedback retry" role="status"><b>자료를 한 번 더 살펴볼까요?</b><p>${esc(f.hint||q.hint)}</p></div>`:''}<div class="button-row">${button('생각 힌트','hint')}${button('개념 다시 보기','concept')}</div>${hintOpen?`<div class="hint">${esc(q.hint)}</div>`:''}`}</section></div>`;}
function result(){const s=active();if(!s)return home();const summary=s.summary||{},p=model.profile;return head('원정 결과',esc(unit(s.unit).goal))+`<section class="learn-panel"><span class="pill">${guestSession?'체험 완료':model.room?'협동 탐구 완료':'탐구 완료'}</span><h2>${esc(unit(s.unit).title)}</h2><p>자료를 읽고 문제를 해결했어요. 배운 내용을 한 문장으로 정리해 보세요.</p>${s.status==='finished'?`<div class="result-grid"><div class="stat"><strong>${summary.firstTry??0} / ${summary.total??s.total}</strong><span>첫 시도에 해결</span></div><div class="stat"><strong>${summary.retries??0}</strong><span>다시 시도</span></div><div class="stat star-stat"><strong>★ <span data-wallet-value>${starBalance()}</span></strong><span>내 통합 별</span></div></div><p class="muted" data-wallet-note>${esc(starNote())}</p><p class="muted">첫 시도와 재시도는 학습 과정을 살펴보는 기록이에요. 단원평가 점수가 아니에요.</p>${summary.reflection?`<div class="evidence"><b>내 말로 정리</b><p>${esc(summary.reflection)}</p></div>`:''}<div class="button-row">${button('학습 지도','home','','primary')}${button('복습할 문제 보기','review')}</div>`:`<label class="field">${esc(unit(s.unit).reflection||'이번에 알게 된 내용은 무엇인가요?')}<textarea id="reflection" maxlength="300" rows="3" placeholder="짧게 써도 좋아요. 아직 헷갈리는 점도 적어 보세요.">${esc(reflectionDrafts.get(s.id)||'')}</textarea></label><div class="button-row">${button(guestSession?'체험 마치기':'학습 기록 저장','finish','','primary')}</div>`}${guestSession?demoPanel(s)+'<p class="muted">로그인하면 한 지역의 6문제를 모두 풀고 기록을 이어갈 수 있어요.</p>':''}</section>`;}
function review(){return head('다시 살펴보기','첫 시도에 어려웠던 문제를 근거와 함께 다시 봐요.')+(me?`<div class="record-list">${cards.length?cards.map(c=>`<article class="learn-panel"><span class="pill">${esc(unitTitle(c.unit))}</span><h2>${esc(c.prompt)}</h2><div class="evidence"><p style="white-space:pre-line">${esc(c.evidence)}</p></div>${c.submitted===false?'<p>아직 답하지 않은 문제예요. 먼저 다시 풀어 보세요.</p>':`<p><b>답:</b> ${esc(c.answer)}</p><p>${esc(c.explanation)}</p>`}${button('이 주제 다시 풀기','reviewStart',`data-unit="${esc(c.unit)}"`,'primary')}</article>`).join(''):'<div class="empty"><h2>아직 복습할 문제가 없어요</h2><p>처음에 어려웠거나 힌트를 본 문제는 여기에 모여요.</p></div>'}</div>`:loginPrompt());}
function records(){return head('내 학습 기록','속도와 전투 점수 대신, 자료를 읽고 해결한 과정을 봐요.')+(me?`<div class="button-row">${button('기록 내려받기','export')}</div><div class="record-list">${model.profile.history?.length?model.profile.history.map(h=>`<article class="learn-panel"><span class="eyebrow">${esc(date(h.completedAt||h.at))}</span><h2>${esc(unitTitle(h.unit))}</h2><p>처음 해결 ${h.firstTry??0} / ${h.total??6} · 재시도 ${h.retries??0} · 힌트 ${h.hints??0}</p>${h.reflection?`<div class="evidence">${esc(h.reflection)}</div>`:''}</article>`).join(''):'<div class="empty"><h2>첫 원정을 시작해 보세요</h2><p>완료한 원정의 학습 과정이 여기에 남아요.</p></div>'}</div>`:loginPrompt());}
function loginPrompt(){return `<section class="learn-panel"><h2>로그인하고 이어서 탐구해요</h2><p>계정에 학습 기록을 저장하고 다른 기기에서도 이어할 수 있어요.</p>${button('로그인','account','','primary')}</section>`;}
function members(r){return `<div class="room-members" aria-label="함께하는 탐사원">${r.members.map(m=>`<span class="member">${esc(m.name)}${m.isHost?' · 방장':''}${m.ready?' ✓':''}</span>`).join('')}</div>`;}
function roomPage(){const r=model.room;if(r)return head('협동 원정',esc(r.title))+`<section class="learn-panel"><span class="pill">${r.locked?'🔒 비밀번호 방':'공개 방'} · 협동</span><h2>${esc(unitTitle(r.unit))}</h2><p>${r.count} / ${r.capacity}명 · ${r.status==='waiting'?'시작 대기':r.status==='playing'?'탐구 중':'탐구 완료'}</p>${members(r)}<p>각자 답을 찾고 해설을 확인하면 같은 지도에서 다음 탐구로 이동해요.</p><div class="button-row">${r.status==='waiting'&&r.hostId===me?.id?button('함께 시작','startRoom',r.count<2?'disabled':'','primary'):r.status==='waiting'?'<span>방장이 시작할 때까지 기다려요.</span>':button('원정으로','resume','','primary')}${button('방 나가기','leave','','danger')}</div><p class="muted">대기실에서 참가할 수 있어요. 90초 이상 연결이 끊기면 방에서 빠지고, 방장이 나가면 다음 대원이 방장을 맡아요.</p></section>`;return head('함께할 원정 찾기','같은 서버의 방에 모여 자료를 함께 탐구해요.')+(me?`<div class="button-row">${button('방 만들기','create','','primary')}${button('새로고침','rooms')}</div><label class="field">방 찾기<input id="roomSearch" type="search" value="${esc(roomQuery)}" placeholder="방 제목 또는 주제"></label><div class="room-list" id="roomList">${roomList()}</div>`:loginPrompt());}
function roomList(){const found=rooms.filter(r=>`${r.title} ${unitTitle(r.unit)} 협동`.includes(roomQuery));return found.length?found.map(r=>`<article class="room-card"><div><h2>${esc(r.title)}</h2><p>${esc(unitTitle(r.unit))} · 협동 · ${r.count}/${r.capacity}명</p><span>${r.locked?'🔒 비밀번호':'공개'} · ${r.status==='waiting'?'대기 중':r.status==='playing'?'진행 중':'종료'}</span></div>${button(r.count>=r.capacity?'가득 참':r.status!=='waiting'?'진행 중':'참가','join',`data-room="${esc(r.id)}" ${r.count>=r.capacity||r.status!=='waiting'?'disabled':''}`,'primary')}</article>`).join(''):`<div class="empty"><h2>${rooms.length?'검색한 방이 없어요':'열린 방이 없어요'}</h2><p>방을 만들면 다른 기기에서도 목록에 나타나요.</p></div>`;}
function guide(){return head('수업 안내')+`<section class="learn-panel"><h2>과학과 디지털을 함께 탐구해요</h2><ol class="concept-list"><li>오늘 배울 주제를 고르고 핵심 개념을 읽어요.</li><li>관찰 자료를 읽고, 근거를 찾아 답을 골라요.</li><li>틀리면 힌트를 보고 다시 답해요. 해설은 정답 후에도 꼭 읽어요.</li><li>한 지역 6문제를 마치고 알게 된 점이나 궁금한 점을 기록해요.</li></ol><h2>40분 수업 예시</h2><p>질문 나누기 5분 → 개인·협동 탐구 20분 → 오답과 근거 비교 10분 → 내 말로 정리 5분</p><h2>모든 게임에서 함께 모으는 별</h2><p>${esc(starRules())}</p><p>통합 허브의 6학년 계정으로 로그인했을 때 지급돼요. 같은 학습 기록을 다시 보내도 중복 지급하지 않아요. 지급 확인 중에는 잠시 기다리면 자동으로 확인해요.</p><p>한 문제 체험과 이전 지딜 계정에는 통합 별을 지급하지 않아요. 학습 기록의 첫 시도·재시도·힌트 사용은 학교 평가 점수가 아니에요.</p><h2>안전하게 탐구하기</h2><p>전기·빛 탐구는 화면의 자료로 진행해요. 콘센트·강한 빛·불을 직접 실험하지 않아요. 모둠 방 제목과 정리 글에는 실명·전화번호·비밀번호를 쓰지 않아요.</p><h2>함께하기</h2><p>로그인한 두 명 이상이 공개 방 또는 비밀번호 방에 모여요. 모든 대원이 문제와 해설을 확인하면 다음 탐구로 함께 이동해요. 진행 중인 방에는 새로 참가할 수 없어요.</p><div class="button-row">${button('교사용 학습 기록','teacher')}<a class="secondary" href="https://science-hub-one.vercel.app/student.html" target="_blank" rel="noopener">과학 통합 허브</a></div></section>`;}
function teacher(){return head('교사용 학습 기록','최근 원정에서 첫 시도, 재시도, 힌트와 학생의 정리 글을 확인해요.')+`<section class="learn-panel"><form id="teacherForm"><label class="field">기존 원정대 관리자 키<input type="password" name="key" required autocomplete="current-password"></label><button class="primary">기록 조회</button></form>${teacherRows.length?`<div class="button-row">${button('CSV 내려받기','teacherExport')}${button('조회 종료','teacherEnd')}</div><div class="record-list">${teacherRows.map(row=>`<article><h3>${esc(row.name)} · ${esc(unitTitle(row.unit))}</h3><p>${esc(date(row.completedAt))} · 첫 시도 ${row.firstTry}/${row.total} · 재시도 ${row.retries} · 힌트 ${row.hints}</p><p>${esc(row.reflection||'정리 글 없음')}</p></article>`).join('')}</div>`:''}</section>`;}
function paint(){updateAccount();const views={home,intro:introduction,mission,result,review,records,rooms:roomPage,guide,teacher};root.innerHTML=(views[page]||home)()+(requestError?`<div class="error" role="alert">${esc(requestError)} ${button('다시 확인','refresh')}</div>`:'');}
function account(){
 if(me){modal(`<h2 id="accountName">${esc(me.name)}</h2><p>${me.hub?'통합 허브 계정으로 학습 기록을 이어가고 있어요.':'이전 지딜 계정의 학습 기록이에요. 통합 계정과 별도로 보관되며 통합 별은 지급되지 않아요.'}</p><div class="button-row">${me.hub?`<a class="secondary" href="${HUB_URL}/game-login.html?settings=1" target="_blank" rel="noopener">통합 닉네임·계정 설정</a>`:button('통합 허브로 로그인','hubLogin','','primary')}<a class="secondary" href="${HUB_URL}/student.html">허브로 돌아가기</a>${button(me.hub?'통합 로그아웃':'이전 계정 로그아웃','logout','','danger')}</div>${me.hub?'<p class="muted">함께 쓰는 기기에서는 마친 뒤 통합 로그아웃해 주세요.</p>':''}`);return;}
 modal(`<h2>통합 허브로 로그인</h2><p>다른 게임과 같은 닉네임으로 학습하고, 내 별을 함께 모아요.</p>${button('통합 허브로 로그인','hubLogin','','primary')}<details class="legacy-account" ${learningIdentity.legacy?'open':''}><summary>이전 지딜 기록</summary><p>이전에 쓰던 지딜 기록은 여기에서 확인해요. 통합 계정과 별도로 보관되며, 통합 별은 지급되지 않아요.</p>${API.getToken()?button('이 기기의 이전 기록 이어보기','legacyResume'):''}<form id="loginForm"><label class="field">이전 닉네임<input name="name" required maxlength="12" autocomplete="username"></label><button class="secondary">로그인 질문 확인</button></form><details class="legacy-account"><summary>이전 방식으로 계정 만들기</summary><form id="joinForm"><label class="field">닉네임 · 실명 대신 별명<input name="name" required minlength="2" maxlength="12" autocomplete="off"></label><label class="field">로그인 질문<input name="hintQ" required minlength="2" maxlength="40" placeholder="내가 정한 비밀 낱말은?"></label><label class="field">나만 아는 답<input name="hintA" required type="password" maxlength="60" autocomplete="new-password"></label><p class="muted">다른 사람이 알기 어려운 답을 정해요. 전화번호나 생일은 쓰지 않아요.</p><label class="field">참가 코드 · 선생님이 설정한 경우<input name="code" autocomplete="off"></label><button class="secondary">이전 방식 계정 만들기</button></form></details></details><p id="loginError" class="error" role="alert"></p>`);
}

// 체험 중인 한 탭 안에서만 지역별 메모를 관리한다. 계정 및 보상 기록과 분리한다.
const demosDone=new Map();
function demoSave(s){
  if(!s||s.status!=='complete'||s!==guestSession)return;
  const reflection=(document.getElementById('reflection')?.value??reflectionDrafts.get(s.id)??'').trim();
  demosDone.set(s.unit,{attempts:s.attempts,reflection});
}
function demoNext(s){
  const at=DEMO_BANK.findIndex(q=>q.unit===s.unit);
  for(let i=1;i<DEMO_BANK.length;i++){
    const id=DEMO_BANK[(at+i)%DEMO_BANK.length].unit;
    if(!demosDone.has(id))return id;
  }
  return null;
}
function demoPanel(s){
  const next=demoNext(s);
  const count=demosDone.size+(demosDone.has(s.unit)?0:1);
  return `<section class="trail-log">
  <p role="status"><b>체험 지역 ${count} / ${DEMO_BANK.length}</b> · ${s.attempts}번 만에 해결${s.hintUsed?' · 힌트 사용':''}</p>
  <progress aria-label="체험한 지역" value="${count}" max="${DEMO_BANK.length}"></progress>
  <div class="button-row">${next?button('다음 지역 · '+esc(unitTitle(next)),'demoNext','','primary'):'<strong>모든 지역을 탐험했습니다.</strong>'}
  ${button('내 탐구 메모 받기','demoFile')}</div>
  <p class="muted">메모는 이 탭에서만 볼 수 있어요. 화면을 새로 열기 전에 내려받으세요.</p></section>`;
}
function downloadDemo(s){
  demoSave(s);
  const parts=['지딜 학습 원정대 · 내 탐구 메모'];
  for(const q of DEMO_BANK){
    const d=demosDone.get(q.unit);
    if(!d)continue;
    parts.push(unitTitle(q.unit)+' ('+d.attempts+'회 시도)\n'+q.explanation+'\n내 메모 · '+(d.reflection||'아직 적지 않음'));
  }
  const blob=new Blob(['\uFEFF'+parts.join('\n\n')],{type:'text/plain;charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download='지딜 탐구 메모.txt';
  document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
document.addEventListener('keydown',e=>{
  if(busy||dialog.open||page!=='mission'||e.repeat||e.isComposing||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||
     e.target.closest('input,textarea,select,[contenteditable]')||!/^[1-4]$/.test(e.key))return;
  const choice=root.querySelector('[data-choice="'+(Number(e.key)-1)+'"]:not(:disabled)');
  if(choice){e.preventDefault();choice.click();}
});


function startDemo(){const q=structuredClone(DEMO_BANK.find(q=>q.unit===selected));guestSession={id:'demo-'+selected,unit:selected,index:0,total:1,status:'playing',question:{...q,number:1,total:1},source:q,feedback:null,attempts:0,hintUsed:false,acknowledged:false};hintOpen=false;go('mission');}
async function begin(id,review=false){if(!me){account();return;}if(model.room)throw Error('먼저 협동 방에서 나와 주세요.');const s=model.session;if(s&&['playing','complete'].includes(s.status)){modal(`<h2>하던 원정이 있어요</h2><p>이어하거나 새 원정으로 바꿀 수 있어요. 새 원정을 시작하면 아직 끝내지 않은 판의 기록은 완료 기록에 남지 않아요.</p>${button('하던 원정 이어하기','resume','','primary')}${button('새 원정 시작','replace',`data-unit="${esc(id)}" data-review="${review}"`)}`);return;}guestSession=null;hintOpen=false;await api('start',{unit:id,review});go('mission');}
function saveFile(name,content,type){const url=URL.createObjectURL(new Blob(['\ufeff'+content],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
function csv(rows){return rows.map(r=>r.map(x=>'"'+String(x??'').replace(/^[=+@-]/,c=>"'"+c).replaceAll('"','""')+'"').join(',')).join('\r\n');}
async function navigate(next){if(next==='account'){account();return;}if(next==='review'&&me)await api('review');if(next==='records'&&me)await api('state');if(next==='rooms'&&me)await api(model.room?'roomState':'rooms');go(next);}
async function act(a,b){const s=active();if(a==='close'){dialog.close();return;}if(a==='account'){account();return;}if(a==='hubLogin'){if(model.room)await api('leave',{roomId:model.room.id});identityEpoch++;resetAccount();await learningIdentity.connect();return;}if(a==='starInfo'){modal(`<h2>내 통합 별</h2><p>${esc(starRules())}</p><p>게임 별은 6학년 통합 계정에서 모으고 허브에서 함께 확인해요. 체험과 이전 지딜 계정에는 통합 별이 지급되지 않아요.</p><p data-wallet-note>${esc(starNote())}</p><div class="button-row">${me?.hub?button('별 다시 확인','refreshStars'):button('통합 허브로 로그인','hubLogin','','primary')}<a class="secondary" href="${HUB_URL}/student.html">허브로 돌아가기</a></div>`);return;}if(a==='refreshStars'){if(me?.hub)await api(model.room?'roomState':'state');return;}if(a==='legacyResume'){learningIdentity.useLegacy();identityEpoch++;resetAccount();await api('state');dialog.close();go('home');return;}if(a==='home'){dialog.close();go('home');return;}if(a==='unit'){selected=b.dataset.unit;go('intro');return;}if(['rooms','records','review','guide','teacher'].includes(a)){await navigate(a);return;}if(a==='demo'){startDemo();return;}if(a==='start'){await begin(selected);return;}if(a==='reviewStart'){await begin(b.dataset.unit,true);return;}if(a==='replace'){dialog.close();guestSession=null;await api('start',{unit:b.dataset.unit,review:b.dataset.review==='true',restart:true});hintOpen=false;go('mission');return;}if(a==='resume'){dialog.close();if(!guestSession&&me)await api(model.room?'roomState':'state');go('mission');return;}if(a==='refresh'){if(me)await api(model.room?'roomState':page==='rooms'?'rooms':'state');return;}
 if(a==='hint'){if(guestSession){s.hintUsed=true;}else await api('hint',{sessionId:s.id,questionId:s.question.id});hintOpen=true;return;}if(a==='concept'){const u=unit(s.unit);modal(`<h2>${esc(u.title)}</h2><ul class="concept-list">${u.concepts.map(c=>`<li>${esc(c)}</li>`).join('')}</ul>`);return;}
 if(a==='answer'){const choice=Number(b.dataset.choice);if(guestSession){if(s.feedback?.correct)return;s.attempts++;s.feedback=choice===s.source.answer?{correct:true,firstTry:s.attempts===1&&!s.hintUsed,answer:s.source.options[s.source.answer],explanation:s.source.explanation}:{correct:false,hint:s.source.hint};}else await api('answer',{sessionId:s.id,questionId:s.question.id,choice});return;}
 if(a==='next'){if(guestSession){if(!s.feedback?.correct)return;s.status='complete';s.question=null;}else await api('next',{sessionId:s.id,questionId:s.question.id});hintOpen=false;return;}
 if(a==='demoFile'&&guestSession&&s.status==='complete'){downloadDemo(s);return;}
 if(a==='demoNext'&&guestSession&&s.status==='complete'){
  demoSave(s);const next=demoNext(s);if(next){selected=next;startDemo();}return;
 }
 if(a==='finish'){const reflection=document.getElementById('reflection')?.value.trim()||'';if(guestSession){demoSave(s);guestSession=null;go('home');return;}await api('finish',{sessionId:s.id,reflection});reflectionDrafts.delete(s.id);if(model.room)await api('leave',{roomId:model.room.id});go('result');return;}
 if(a==='export'){saveFile('지딜_학습기록.json',JSON.stringify({format:'gdeal-learning-v1',name:me.name,history:model.profile.history},null,2),'application/json');return;}
 if(a==='create'){modal(`<h2>협동 방 만들기</h2><form id="roomForm"><label class="field">방 제목<input name="title" required maxlength="40" placeholder="예: 6학년 2반 · 파란 모둠"></label><label class="field">학습 주제<select name="unit">${UNITS.map(u=>`<option value="${u.id}" ${u.id===selected?'selected':''}>${esc(u.title)}</option>`).join('')}</select></label><label class="field">정원<select name="capacity">${[2,3,4,5,6].map(n=>`<option value="${n}" ${n===4?'selected':''}>${n}명</option>`).join('')}</select></label><label class="field">방 비밀번호 · 비우면 공개<input name="password" type="password" maxlength="40" autocomplete="new-password"></label><p>모드: 협동 · 시작 전 참가 가능</p><button class="primary">방 만들기</button></form><p class="error" id="formError" role="alert"></p>`);return;}
 if(a==='join'){const r=rooms.find(r=>r.id===b.dataset.room);if(!r)return;if(r.locked){modal(`<h2>${esc(r.title)}</h2><form id="passwordForm" data-room="${esc(r.id)}"><label class="field">방 비밀번호<input name="password" type="password" required autocomplete="off"></label><button class="primary">참가</button></form><p id="formError" class="error" role="alert"></p>`);}else{guestSession=null;await api('join',{roomId:r.id});go('rooms');}return;}
 if(a==='startRoom'){guestSession=null;await api('startRoom',{roomId:model.room.id});hintOpen=false;go('mission');return;}if(a==='leave'){await api('leave',{roomId:model.room.id});await api('rooms');go('rooms');return;}
 if(a==='logout'){const wasHub=!!me?.hub;try{if(model.room)await api('leave',{roomId:model.room.id});}catch{}identityEpoch++;learningIdentity.playing(false);API.setToken(null);API.setAdminKey(null);resetAccount();dialog.close();go('home');if(wasHub){try{await learningIdentity.disconnect();}finally{location.assign(`${HUB_URL}/game-login.html?logout=1`);}}return;}
 if(a==='teacherEnd'){teacherRows=[];API.setAdminKey(null);go('guide');return;}if(a==='teacherExport'){saveFile('지딜_학습관찰.csv',csv([['닉네임','주제','완료시각','첫시도','문제수','재시도','힌트','정리'],...teacherRows.map(r=>[r.name,unitTitle(r.unit),date(r.completedAt),r.firstTry,r.total,r.retries,r.hints,r.reflection])]),'text/csv;charset=utf-8');}
}
document.addEventListener('click',e=>{const nav=e.target.closest('[data-nav]'),b=e.target.closest('[data-action]');if(nav){void task(()=>navigate(nav.dataset.nav));return;}if(b)void task(()=>act(b.dataset.action,b)).then(()=>{
 if(!['next','answer','hint','demo','demoNext','finish','demoFile'].includes(b.dataset.action))return;
 const target=b.dataset.action==='answer'?root.querySelector('.feedback'):
   b.dataset.action==='hint'?root.querySelector('.hint'):
   b.dataset.action==='demoFile'?root.querySelector('.trail-log'):
   root.querySelector('.question-panel,.learn-panel,.learn-hero');
 if(target){
  target.setAttribute('tabindex','-1');target.focus({preventScroll:true});
  if(target.getBoundingClientRect().top<0||target.getBoundingClientRect().bottom>innerHeight)
    target.scrollIntoView({block:['answer','hint'].includes(b.dataset.action)?'center':'start'});
 }
});});
root.addEventListener('input',e=>{if(e.target.id==='reflection'&&active())reflectionDrafts.set(active().id,e.target.value);if(e.target.id==='roomSearch'){roomQuery=e.target.value.trim();document.getElementById('roomList').innerHTML=roomList();}});
document.addEventListener('submit',e=>{const f=e.target;if(!['loginForm','recoverForm','joinForm','roomForm','passwordForm','teacherForm'].includes(f.id))return;e.preventDefault();if(busy)return;const d=Object.fromEntries(new FormData(f));void task(async()=>{try{
 if(f.id==='loginForm'){const r=await API.find(d.name.trim());loginName=r.name;dialogBody.innerHTML=`<h2>로그인 확인</h2><form id="recoverForm"><label class="field">${esc(r.hint)}<input name="answer" type="password" required autocomplete="current-password"></label><button class="primary">로그인</button></form><p id="loginError" class="error" role="alert"></p>${button('닫기','close')}`;return;}
 if(f.id==='recoverForm'||f.id==='joinForm'){const r=f.id==='recoverForm'?await API.recover(loginName,d.answer):await API.join({...d,teamId:'koalbot',avatar:'a02',level:'student'});learningIdentity.useLegacy();identityEpoch++;resetAccount();API.setToken(r.token);me=r.state.users[r.state.me];await api('state');dialog.close();go('home');return;}
 if(f.id==='roomForm'){await api('create',{...d,capacity:Number(d.capacity)});guestSession=null;dialog.close();go('rooms');return;}
 if(f.id==='passwordForm'){await api('join',{roomId:f.dataset.room,password:d.password});guestSession=null;dialog.close();go('rooms');return;}
 if(f.id==='teacherForm'){teacherRows=[];const response=await fetch(`${API_BASE}/admin`,{method:'POST',headers:{'content-type':'text/plain;charset=UTF-8'},body:JSON.stringify({adminKey:d.key,type:'learningOverview'}),signal:AbortSignal.timeout(15000)});const r=await response.json();if(!response.ok||!r.result?.ok)throw Error(r.error||r.result?.reason||'학습 기록 조회 실패');teacherRows=r.result.rows;if(!teacherRows.length)status('아직 완료한 학습 기록이 없어요.');return;}
 }catch(error){const el=document.getElementById('formError')||document.getElementById('loginError');if(el)el.textContent=error.message;throw error;}});});
window.addEventListener('storage',e=>{if(!learningIdentity.legacy||me?.hub)return;if(e.key==='hanmadang-monster-token'&&e.newValue!==API.getToken()){identityEpoch++;API.setToken(e.newValue);resetAccount();void boot();}});
document.addEventListener('visibilitychange',()=>{if(document.hidden)return;if(me?.hub)void learningIdentity.refresh().catch(()=>{});if(!busy)void poll(!!me?.hub);});
async function poll(force=false){
 if(busy||polling||document.hidden||!me||(!force&&!model.room&&page!=='rooms'&&!(me.hub&&rewards.pending>0)))return;
 polling=true;
 try{const r=await api(model.room?'roomState':page==='rooms'?'rooms':'state');const sig=JSON.stringify({profile:r.profile,session:r.session,room:r.room,rooms:r.rooms});if(sig!==seenSignature){seenSignature=sig;if(!dialog.open&&!busy){if(model.room?.status==='playing'&&page==='rooms')page='mission';paint();}}if(!connected){connected=true;status(sessionNote());}}
 catch(e){connected=false;status(me?(model.room||page==='rooms'?'방 연결을 확인하지 못했어요. 다시 연결되면 진행을 가져옵니다.':'별 지급을 확인하지 못했어요. 연결되면 다시 확인해요.'):e.message,true);if(!me)paint();}
 finally{polling=false;}
}

setInterval(()=>void poll(),5000);
window.addEventListener('learningidentity:lost',()=>{if(!me?.hub)return;identityEpoch++;resetAccount();page='home';if(dialog.open)dialog.close();status('통합 로그인이 끝났어요. 다시 로그인해 주세요.',true);paint();});
window.addEventListener('learningidentity:update',event=>{if(!me?.hub||!event.detail?.nickname)return;me.name=event.detail.nickname;updateAccount();const name=document.getElementById('accountName');if(name)name.textContent=me.name;});
setInterval(()=>learningIdentity.playing(!!me&&!guestSession&&model.session?.status==='playing'&&page==='mission'&&!document.hidden),1000);
async function boot(){
 updateAccount();paint();await identityReady;
 if(!learningIdentity.student&&!(learningIdentity.legacy&&API.getToken())){
  status(learningIdentity.error||'로그인 없이 주제별 한 문제를 체험할 수 있어요.',!!learningIdentity.error);return;
 }
 await task(async()=>{await api('state');page='home';});
}
void boot();
