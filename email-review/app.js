const $=id=>document.getElementById(id),cfg=window.TAXI_CONFIG||{};let db,state={services:null},driver=new URLSearchParams(location.search).get('driver')==='1',admin=false,savingService=false,viewEpoch=0;
const serviceInfo={"airport": ["공항 픽업·샌딩", "✈", "공항 이동 및 짐 운송 범위와 요금은 기사님과 확인해 주세요."], "long": ["장거리 운행", "↗", "시외·장거리 운송 범위와 요금은 기사님과 확인해 주세요."], "cargo": ["콜밴·용달 운송", "▣", "짐의 종류와 크기, 소량 화물 및 거래처 납품 등 운송 조건을 확인해 주세요."], "moving": ["소형이사·짐 운송", "□", "이사 물품과 상하차 조건은 기사님과 협의해 주세요."], "express": ["당일배송·긴급화물", "⚡", "당일 운송 가능 여부와 물품 정보를 기사님과 확인해 주세요."], "parcel": ["꽃·각종 물품 배송", "✿", "배송 물품과 취급 조건을 기사님과 확인해 주세요."], "logistics": ["농수산물·상가 물류", "▤", "보따리무역, 소량 화물, 거래처 납품, 농수산물 및 상가 물류의 운송 조건을 협의해 주세요."], "event": ["단체행사 짐 운송", "▦", "단체행사·야유회·수련회 물품과 운송 일정을 협의해 주세요."], "luggage": ["짐 동반 이동", "▣", "짐 동반 조건 및 탑승 가능 인원은 기사님과 확인해 주세요."]};
function serviceOpen(k){return state.services?.[k]===true}
function settingRow(k,label){const on=serviceOpen(k);return `<div class="driver-service"><b id="setting-${k}">${label}</b><div class="service-switch-control"><span class="switch-status" aria-hidden="true">${on?'운영 중':'중지'}</span><button class="service-switch" type="button" role="switch" aria-checked="${on}" aria-labelledby="setting-${k}" onclick="toggleService('${k}')" ${!state.services||savingService?'disabled':''}><span class="switch-track" aria-hidden="true"></span></button></div></div>`}

function callDriver(){location.href='tel:01053611822'}
function textDriver(){location.href='sms:01053611822'}
function toast(t){$('toast').textContent=t;$('toast').classList.remove('hidden');setTimeout(()=>$('toast').classList.add('hidden'),3500)}
async function rpc(name,args={}){if(!db)throw Error('연결 설정이 필요합니다.');const {data,error}=await db.rpc(name,args);if(error)throw Error(error.message);return data}
const serviceIcons={"airport": "<path d=\"M17 21v-8l4-4c1.5-1.5 1.5-3 0-4.5S18 3 16.5 4.5l-4 4-8-1-2 2 7 4-4 4-3-.5L1 18l5 2 2 3 1.5-1.5-.5-3 4-4 2 7z\" transform=\"translate(1 0) scale(.92)\"/>", "long": "<path d=\"M8 3 3 21M16 3l5 18M12 3v3m0 4v4m0 4v3\"/>", "cargo": "<path d=\"M3 17V9a2 2 0 0 1 2-2h11l5 5v5h-3m-10 0h6M5 10h6v4H5zm8 0h3l3 4h-6z\"/><circle cx=\"6\" cy=\"17\" r=\"2\"/><circle cx=\"16\" cy=\"17\" r=\"2\"/>", "moving": "<rect x=\"3\" y=\"13\" width=\"8\" height=\"8\" rx=\"1\"/><rect x=\"13\" y=\"13\" width=\"8\" height=\"8\" rx=\"1\"/><rect x=\"8\" y=\"3\" width=\"8\" height=\"8\" rx=\"1\"/><path d=\"M12 3v3M7 13v3m10-3v3\"/>", "express": "<path d=\"M5 6h10v12H5m10-8h4l3 4v4h-3M2 9h6M1 13h5M2 17h2m6 1h5\"/><circle cx=\"8\" cy=\"18\" r=\"2\"/><circle cx=\"17\" cy=\"18\" r=\"2\"/>", "parcel": "<path d=\"M12 13v8m0-4c-4 0-6-2-6-4 3 0 5 1 6 4m0 2c4 0 6-2 6-4-3 0-5 1-6 4\"/><circle cx=\"12\" cy=\"8\" r=\"2\"/><path d=\"M10 6C6 1 3 7 8 8c-5 2-1 7 2 3 0 5 6 5 4 0 3 4 7-1 2-3 5-1 2-7-2-2 1-5-5-5-4 0Z\"/>", "logistics": "<path d=\"M3 11h18l-2 9H5zM3 11l4-7m14 7-4-7M8 14v3m4-3v3m4-3v3M8 8c0-4 3-5 4-5 1 3 0 5-4 5Zm6 0c0-3 2-4 4-4\"/>", "event": "<rect x=\"3\" y=\"13\" width=\"8\" height=\"8\" rx=\"1\"/><rect x=\"13\" y=\"13\" width=\"8\" height=\"8\" rx=\"1\"/><circle cx=\"8\" cy=\"5\" r=\"2\"/><circle cx=\"16\" cy=\"5\" r=\"2\"/><path d=\"M4 11a4 4 0 0 1 8 0m0 0a4 4 0 0 1 8 0M7 13v3m10-3v3\"/>", "luggage": "<rect x=\"5\" y=\"7\" width=\"14\" height=\"14\" rx=\"2\"/><path d=\"M9 7V3h6v4M9 11v6m6-6v6M8 21v2m8-2v2\"/>"};
function renderServices(){const keys=Object.keys(serviceInfo);$('serviceCards').innerHTML=state.services?keys.filter(serviceOpen).map(k=>`<button type="button" onclick="callDriver()"><span aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${serviceIcons[k]}</svg></span>${serviceInfo[k][0]}<small class="service-description">${serviceInfo[k][2]}</small><small>전화 문의 →</small></button>`).join('')||'<p class="note">운영 서비스는 전화로 문의해 주세요.</p>':'<p class="note">서비스 정보를 불러오는 중이거나 연결이 어렵습니다. 전화 문의를 이용해 주세요.</p>';if(admin)$('driverServices').innerHTML=keys.map(k=>settingRow(k,serviceInfo[k][0])).join('');}
async function refresh(){try{state=await rpc('taxi_available');renderServices()}catch(e){state={services:null};renderServices();if(driver)toast('서비스 설정 조회 실패: '+e.message)}}
async function toggleService(k){if(!admin||savingService||!state.services||!Object.hasOwn(serviceInfo,k))return;savingService=true;renderServices();try{await rpc('taxi_service_config',{p_service:k,p_enabled:!serviceOpen(k)});toast('운영 설정 저장 완료')}catch(e){toast(e.message)}finally{savingService=false;await refresh()}}
async function view(){const epoch=++viewEpoch;admin=false;let allowed=false;if(driver&&db){try{const {data}=await db.auth.getSession();if(data.session)allowed=await rpc('taxi_is_admin')}catch{}}if(epoch!==viewEpoch)return;admin=driver&&allowed;if(driver&&db){const {data}=await db.auth.getSession();if(epoch!==viewEpoch)return;$('loginStatus').textContent=data.session&&!admin?'로그인되었습니다. 관리자 권한 승인 후 이용 가능합니다.':'';}$('customer').classList.toggle('hidden',driver);$('login').classList.toggle('hidden',!driver||admin);$('driver').classList.toggle('hidden',!admin);$('switchLabel').textContent=driver?'고객 홈페이지':'기사님 관리';$('customerNav').classList.toggle('hidden',driver);if(admin)await renderAccountEmail();await refresh()}
async function toggleView(){const u=new URL(location.href);driver=!driver;if(driver)u.searchParams.set('driver','1');else u.searchParams.delete('driver');u.hash='';history.pushState(null,'',u);await view();window.scrollTo(0,0)}
window.addEventListener('popstate',()=>{const next=new URLSearchParams(location.search).get('driver')==='1';if(next!==driver){driver=next;view().then(()=>{if(!driver&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();else window.scrollTo(0,0)})}});
$('loginform').onsubmit=async e=>{e.preventDefault();try{if(!db)throw Error('연결 설정이 필요합니다.');const {error}=await db.auth.signInWithPassword({email:$('email').value,password:$('password').value});if(error)throw error;$('password').value='';await view();if(!admin){await db.auth.signOut();toast('기사님 권한이 없습니다.')}}catch(e){toast(e.message)}};
async function logout(){if(db)await db.auth.signOut();await view()}
$('kakaoLogin').onclick=async()=>{try{if(!db)throw Error('연결 설정이 필요합니다.');$('kakaoLogin').disabled=true;const redirectTo=new URL('./?driver=1',location.href).href;const {error}=await db.auth.signInWithOAuth({provider:'kakao',options:{redirectTo}});if(error)throw error}catch(e){$('kakaoLogin').disabled=false;toast(e.message)}};
async function initAuth(){if(cfg.url&&cfg.key&&window.supabase){db=window.supabase.createClient(cfg.url,cfg.key);await db.auth.getSession();db.auth.onAuthStateChange((event)=>{if(event==='SIGNED_IN'||event==='SIGNED_OUT'||event==='USER_UPDATED')setTimeout(()=>view(),0)})}await view();}
initAuth();setInterval(()=>{if(!document.hidden&&!savingService)refresh()},15000);window.addEventListener('focus',()=>{if(!savingService)refresh()});

function goHome(event){if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();const u=new URL(location.href);u.searchParams.delete('driver');u.hash='';const wasDriver=driver;if(u.href!==location.href)history.pushState(null,'',u);driver=false;if(wasDriver)view().then(()=>window.scrollTo({top:0,behavior:'instant'}));else window.scrollTo({top:0,behavior:'instant'});}
function showFareContact(){const dialog=$('fareContact');if(!dialog.open)dialog.showModal();}
$('fareContact').addEventListener('click',e=>{if(e.target===$('fareContact')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});

if(new URLSearchParams(location.search).get('email')==='1'&&driver)$('emailFallback').hidden=false;

// Account settings: only the currently authenticated, approved administrator.
async function currentAdminUser(){
 if(!db||!driver||!admin)throw Error('기사님 로그인이 필요합니다.');
 const {data,error}=await db.auth.getUser();
 if(error||!data.user||!(await rpc('taxi_is_admin')))throw Error('관리자 권한을 확인할 수 없습니다.');
 return data.user;
}
async function renderAccountEmail(){
 $('setPasswordForm').hidden=true; $('linkEmailForm').hidden=true;
 try{const u=await currentAdminUser();
 $('accountEmail').textContent=u.email?'등록 이메일: '+u.email+(u.email_confirmed_at?' (인증 완료)':' (인증 필요)'):'등록된 이메일이 없습니다.';
 $('linkEmailForm').hidden=!!u.email;
 $('setPasswordForm').hidden=!(u.email&&u.email_confirmed_at);
 }catch(e){$('accountEmail').textContent='계정 정보를 확인할 수 없습니다.';}
}
$('linkEmailForm').onsubmit=async e=>{
 e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;
 try{const u=await currentAdminUser();if(u.email)throw Error('이미 이메일이 등록되어 있습니다.');
 const email=$('linkEmail').value.trim();const redirect=new URL('./?driver=1',location.href).href;
 const {error}=await db.auth.updateUser({email},{emailRedirectTo:redirect});if(error)throw error;
 $('accountStatus').textContent='인증 메일을 확인하세요. 인증 후 다시 로그인해 주세요.';
 }catch(e){$('accountStatus').textContent=e.message;}finally{b.disabled=false;}
};
$('setPasswordForm').onsubmit=async e=>{
 e.preventDefault();const b=e.currentTarget.querySelector('button');b.disabled=true;
 try{const u=await currentAdminUser();if(!u.email||!u.email_confirmed_at)throw Error('이메일 인증이 필요합니다.');
 const password=$('newPassword').value;if(password.length<12||password!==$('confirmPassword').value)throw Error('비밀번호 길이와 일치 여부를 확인하세요.');
 const {error}=await db.auth.updateUser({password});if(error)throw error;
 $('accountStatus').textContent='비밀번호 설정 완료. 이메일 로그인을 별도 창에서 확인하세요.';
 }catch(e){$('accountStatus').textContent=e.message;}finally{$('newPassword').value='';$('confirmPassword').value='';b.disabled=false;}
};
