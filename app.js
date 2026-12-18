(function () {
  const $ = (id) => document.getElementById(id);
  const statusEl=$('status'), errorEl=$('error'), resultEl=$('result'), rawEl=$('raw');
  const runBtn=$('run'), filesInput=$('files'), replaceInput=$('replaceFiles'), depthSel=$('depth');
  const dropZone=$('drop'), dropText=$('dropText'), thumbsEl=$('thumbs');
  let teamId='default',teamName='',currentUser='',hasArk=false;
  let arkTask=null,arkBusy=false,arkTimer,arkVersion=0;
  let frameSource="",frameReady=false;
  let images=[], controller=null, lastResult=null;
  let imageSeq=0, dragIndex=null, replaceIndex=null;

  const backend='https://lab-safety-group-420079918.butterybat5.chatgpt.site';
  const plan=$('modelPlan'),names={'step-5':'Step-5','qwen3-vl-plus':'千问 Qwen3-VL-Plus','deepseek-v4-pro':'DeepSeek V4 Pro'};
  const picks=[$('readerA'),$('readerB'),$('judge')];
  const review=m=>m==='deepseek-v4-pro'||m.startsWith('review:');
  const raw=m=>m.replace(/^review:/,'');
  const modelList=()=>picks.map(e=>e.value).filter(Boolean);
  function modelName(model){
    if(names[model])return names[model];
    const id=raw(model);
    return id.startsWith('cmd:')?'Command Code · '+id.slice('cmd:'.length):'百炼 · '+id;
  }
  const modelNames=models=>models.map(modelName).join(' + ');
  function describePlan(){
    const models=modelList(),visionModels=models.filter(m=>!review(m)),judge=models.find(review);
    $('planTitle').textContent=models.length===1?'单模型识图':models.length===2?'双模型联合分析':'三模型联合分析';
    $('planInfo').textContent='图片发送给 '+modelNames(visionModels)+(visionModels.length===2?' 分别识图，逐类合并证据。':' 识图。')+
      (judge?modelName(judge)+' 只接收文字证据和现场条件进行复核。':'')+'最终生成一份六类报告。';
    for(const el of picks)for(const option of el.options)
      option.disabled=!!option.value&&picks.some(other=>other!==el&&raw(other.value)===raw(option.value));
    plan.value=Array.from(plan.options).some(o=>o.value===models.join(','))?models.join(','):'custom';
  }
  function preset(){
    const ids=plan.value.split(','),readers=ids.filter(m=>!review(m));
    picks[0].value=readers[0];picks[1].value=readers[1]||'';picks[2].value=ids.find(review)||'';
    describePlan();
  }
  function catalog(enabled=Object.keys(names)){
    const prior=modelList(),readers=enabled.filter(m=>!review(m)),reviews=enabled.filter(review);
    const top=['step-5','qwen3-vl-plus','qwen4-max','qwen3.7-plus','qwen3.8-flash','deepseek-v4-pro','review:qwen-plus','review:deepseek-v4.1-flash'];
    for(const [i,el] of picks.entries()){
      el.replaceChildren();
      if(i>0)el.add(new Option(i===1?'不添加':'不复核',''));
      const list=i===2?reviews:readers;
      for(const id of [...top.filter(m=>list.includes(m)),...list.filter(m=>!top.includes(m)).sort()])el.add(new Option(modelName(id),id));
    }
    for(const option of plan.options)option.disabled=option.value==='custom'||!option.value.split(',').every(m=>enabled.includes(m));
    if(prior.length&&prior.every(m=>enabled.includes(m))&&prior.some(m=>!review(m))){
      const visual=prior.filter(m=>!review(m));
      picks[0].value=visual[0];picks[1].value=visual[1]||'';picks[2].value=prior.find(review)||'';
      describePlan();
    }else{
      picks[0].value=readers.includes('step-5')?'step-5':picks[0].value;
      picks[2].value=readers.length&&reviews.includes('deepseek-v4-pro')?'deepseek-v4-pro':'';
      describePlan();
    }
    $('catalogHint').textContent=!readers.length?'本组尚未配置视觉模型，请组主在「小组 API」中配置。':enabled.length>3?'可选 '+readers.length+' 个识图选项、'+reviews.length+' 个文字复核选项。通过名称前缀可区分百炼和 Command Code。':'本组可用 '+readers.length+' 个识图模型。';
  }
  plan.addEventListener('change',preset);
  for(const el of picks)el.addEventListener('change',describePlan);
  catalog();
  let verified=false,personal=false,testing=false,verifying=false;
  const endpoint=$('endpoint'),modelId=$('modelId'),apiKey=$('apiKey'),jsonMode=$('jsonMode');
  const personalFields=[endpoint,modelId,apiKey,jsonMode];
  const modes=[$('groupMode'),$('personalMode')];
  function testMessage(message='',ok=false){
    $('testResult').textContent=message;
    $('testResult').className='custom-test-result'+(message?(ok?' show ok':' show err'):'');
  }
  function personalConfig(){
    let url;
    try{url=new URL(endpoint.value.trim());}catch{throw Error('请填写完整的 HTTPS 接口地址。');}
    if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||
       url.origin===backend||url.origin===location.origin){
      throw Error('请填写服务商的 HTTPS 接口地址，不要在地址中包含凭据、查询参数或片段。');
    }
    url.pathname=url.pathname.replace(/\/+$/,'');
    if(url.pathname==='/'||url.pathname==='')url.pathname='/v1/chat/completions';
    else if(url.pathname.endsWith('/v1'))url.pathname+='/chat/completions';
    const id=modelId.value.trim(),key=apiKey.value.trim();
    if(!id||!key)throw Error('请填写视觉模型 ID 和个人 API Key。');
    if(!/^[\x21-\x7e]+$/.test(key))throw Error('密钥包含空格或非英文字符，请检查后重试。');
    return {url:url.href,id,key,json:jsonMode.checked};
  }
  function switchMode(usePersonal){
    if(controller||testing||verifying||personal===usePersonal)return;
    personal=usePersonal;syncArk();$('openAdmin').hidden=!isAdmin;
    modes.forEach((button,i)=>button.setAttribute('aria-pressed',String(personal===(i===1))));
    $('groupContext').hidden=$('groupNote').hidden=personal;
    $('personalPanel').hidden=$('personalModel').hidden=!personal;
    reports.clear();resetReport();showError('');testMessage();updateRunState();
    setStatus(personal?'填写个人接口、模型 ID 和密钥后即可分析。':verified?'组内模型已授权。':'请登录并确认组内模型权限。');
  }
  modes[0].onclick=()=>{
    if(!token&&personal){returnToLogin();return;}
    switchMode(false);
  };
  modes[1].onclick=()=>switchMode(true);
  function configChanged(){
    reports.clear();resetReport();showError('');testMessage();updateRunState();
    setStatus('个人 API 配置已更新。');
  }
  for(const el of personalFields)el.addEventListener('input',()=>{
    // A key entered for one host must never follow an edited destination.
    if(el===endpoint)apiKey.value='';
    configChanged();
  });
  $('forgetApi').onclick=()=>{
    endpoint.value=modelId.value=apiKey.value='';jsonMode.checked=true;
    configChanged();setStatus('个人 API 配置已清除。');
  };
  async function direct(config,messages,signal,test=false){
    const body={model:config.id,messages,stream:false,max_tokens:test?64:8192};
    if(!test&&config.json)body.response_format={type:'json_object'};
    if(!test&&/^step-5(?:-preview)?$/i.test(config.id)){
      body.reasoning_effort='low';body.temperature=0.1;
    }
    let response;
    try{
      response=await fetch(config.url,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.key},body:JSON.stringify(body)});
    }catch(e){
      if(signal.aborted)throw signal.reason;
      throw Error('无法直连接口，请检查地址、网络和服务商的跨域访问（CORS）设置。');
    }
    const hints={400:'请检查模型、图片支持及 JSON 模式。',401:'请检查 API Key。',403:'请检查模型权限。',404:'请核对接口地址和模型 ID。',429:'请检查个人额度或稍后再试。'};
    if(!response.ok)throw Error('个人接口返回 HTTP '+response.status+'。'+(hints[response.status]||'请检查服务商状态。'));
    const data=await response.json().catch(()=>null),choice=data?.choices?.[0];
    if(data?.error||!choice?.message)throw Error('请确认接口支持 Chat Completions 非流式响应。');
    if(test)return;
    const text=choice.message.content;
    if(choice.finish_reason==='length')throw Error('模型输出达到上限，请减少图片或更换模型。');
    if(typeof text!=='string'||!text.trim())throw Error('模型没有返回可解析的文字报告。');
    return text.split(config.key).join('[已隐藏]');
  }
  $('testApi').onclick=async()=>{
    if(!personal||testing||controller)return;
    testing=true;updateRunState();testMessage('正在测试文字连接…',true);
    try{
      const cfg=personalConfig();
      await direct(cfg,[{role:'user',content:'只回复 OK'}],AbortSignal.timeout(25000),true);
      testMessage('已连接 '+new URL(cfg.url).hostname+'。图片识别能力需在分析时确认。',true);
    }catch(e){testMessage(e.name==='TimeoutError'?'接口测试超时，请稍后再试。':e.message);}
    finally{testing=false;updateRunState();}
  };
  async function personalReport(cfg,views,depth,conditions,scope,signal){
    const messages=await vision.messages(views,depth,conditions,scope,true);
    const text=await direct(cfg,messages,signal);
    signal.throwIfAborted();
    try{return vision.parse(text,views,conditions);}
    catch{throw Error('个人模型未返回完整的六类风险报告，请确认模型支持图片和 JSON 输出。');}
  }
  function quota(result){
    $('quota').dataset.balance=result.personalRemaining+' / '+result.personalLimit;
    updateSummary();
    $('quota').textContent='今日个人剩余 '+result.personalRemaining+' / '+result.personalLimit+' 次，已用 '+result.personalUsed+' 次。北京时间零点重置。';
  }
  // Some photo apps append private data after the JPEG end marker. Skip
  // length-delimited segments so an embedded EXIF thumbnail cannot end the main image.
  async function uploadPhoto(file){
    if(file.type!=='image/jpeg')return file;
    const tail=new Uint8Array(await file.slice(-2).arrayBuffer());
    if(tail[0]===0xff&&tail[1]===0xd9)return file;
    const bytes=new Uint8Array(await file.arrayBuffer());
    if(bytes[0]!==0xff||bytes[1]!==0xd8)return file;
    let offset=2,scanned=false;
    while(offset<bytes.length){
      const marker=bytes.indexOf(0xff,offset);
      if(marker<0||(!scanned&&marker!==offset))break;
      offset=marker+1;
      while(bytes[offset]===0xff)offset++;
      const code=bytes[offset++];
      if(code===0xd9&&scanned)return file.slice(0,offset,file.type);
      if(code===0||code===1||(code>=0xd0&&code<=0xd7))continue;
      if(code===0xda)scanned=true;
      const length=bytes[offset]*256+bytes[offset+1];
      if(!(length>=2))break;
      offset+=length;
    }
    throw Error('JPEG 图片缺少完整的结束标记，请重新导出为 JPG 或 PNG 后上传。');
  }
  async function groupRequest(path,data,signal,files=[]){
    const session=token,originTeam=teamId;
    const payload=JSON.stringify({team:teamId,...data,token});
    const body=files.length?new FormData():payload;
    if(files.length){
      body.append('payload',payload);
      for(const [i,file] of files.entries()){
        body.append('photo',await uploadPhoto(file),'photo-'+i);
      }
      if(session!==token||originTeam!==teamId)throw Error('账号或小组已切换。');
    }
    let response;
    try{response=await fetch(backend+'/api/'+path,{method:'POST',redirect:'error',cache:'no-store',credentials:'omit',signal,
      headers:files.length?{}:{'Content-Type':'application/json'},body});}
    catch(e){if(signal.aborted)throw e;throw Error('无法连接组内服务，请检查网络后重试。');}
    if(session!==token||originTeam!==teamId)throw Error('账号或小组已切换。');
    if(path==='record-photo'&&response.ok)return response.blob();
    const result=await response.json().catch(()=>({}));
    if(session!==token||originTeam!==teamId)throw Error('账号或小组已切换。');
    if(Number.isInteger(result.remaining))quota(result);
    if(response.status===401){
      if(['challenge','resume','forget'].includes(path)){await clearSaved();throw Error('本机快捷登录已失效，请输入密码重新登录。');}
      signOut();
    }
    if(response.status===403&&result.error!=='视频任务凭据无效。'&&['check','analyze','records','record','record-photo','video','video-status'].includes(path)){
      rememberArk(null);resetArk();panel.reset();$('teamHistory').hidden=true;
      $('activeTeam').textContent='小组权限已变更';$('sharingHint').textContent='请点击右上角头像刷新权限。';
      verified=false;hasArk=false;syncArk();reports.clear();$('identity').textContent='组内模型未授权';$('quota').textContent='';updateRunState();
    }
    // The default group's JSON endpoint accepts the same analysis without an archive.
    // Only this precise pre-charge failure is safe to resubmit.
    if(path==='analyze'&&originTeam==='default'&&files.length&&response.status===503&&
       result.error==='原图保存失败，未提交模型。'){
      signal.throwIfAborted();
      if(!confirm('原图暂时无法保存，本次尚未扣次。是否继续分析？组内记录将只保存报告，照片仍会发给所选模型，提交扣 1 次。'))throw Error(result.error);
      signal.throwIfAborted();
      if(session!==token||originTeam!==teamId)throw Error('账号或小组已切换。');
      const report=await groupRequest(path,data,signal);
      report.recordWarning='本次原图未归档。'+(report.recordWarning||'');
      return report;
    }
    if(!response.ok||(['analyze','check'].includes(path)&&!Number.isInteger(result.remaining)))throw Error(result.error||'组内服务未返回有效结果，请稍后再试。');
    return result;
  }
  let token='',isAdmin=false;
  const request=(route,data={})=>groupRequest(route,data,AbortSignal.timeout(20000));
  // Store a non-exportable signing key in this browser only. Passwords and
  // active login tokens never go into persistent application storage.
  let savedDevice=null;
  const encode64=buffer=>btoa(String.fromCharCode(...new Uint8Array(buffer)));
  function deviceStore(action,record){
    return new Promise((resolve,reject)=>{
      const open=indexedDB.open('lab-safety-step5-login',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('device');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('device',action==='get'?'readonly':'readwrite');
        const store=tx.objectStore('device');
        const op=action==='set'?store.put(record,'current'):action==='clear'?store.delete('current'):store.get('current');
        tx.oncomplete=()=>{db.close();resolve(op.result)};
        tx.onabort=()=>{db.close();reject(tx.error)};
      };
    });
  }
  function showSaved(){
    $('savedLogin').hidden=registering||!savedDevice;
    $('quickLogin').textContent=savedDevice?savedDevice.name+' · 一键登录':'';
  }
  async function clearSaved(){
    savedDevice=null;showSaved();
    await deviceStore('clear').catch(()=>{});
  }
  async function deviceRequest(route){
    const {id,key}=savedDevice;
    const {nonce}=await request('challenge',{id});
    const bytes=new TextEncoder().encode('lab-safety/'+route+'/'+id+'/'+nonce);
    const signature=encode64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,bytes));
    return request(route,{id,signature});
  }
  let registering=false;
  function selectEntry(create){
    registering=create;showSaved();
    $('loginTab').setAttribute('aria-pressed',String(!create));
    $('register').setAttribute('aria-pressed',String(create));
    $('entryHeading').textContent=create?'创建组内账号':'登录工作台';
    $('enterBtn').textContent=create?'注册并进入工作台':'登录并进入工作台';
    $('repeatField').hidden=!create;$('repeatPass').required=create;
    if($('password').type==='text')$('showPass').onclick();
    $('password').autocomplete=create?'new-password':'current-password';
    $('password').value=$('repeatPass').value=$('accountMsg').textContent='';
  }
  const avatar=$('avatar'),accountPanel=$('groupPanel'),corner=$('accountCorner');
  function accountMenu(open){
    accountPanel.hidden=!open;
    avatar.setAttribute('aria-expanded',String(open));
    if(!open){$('changeBox').open=false;$('changePassword').reset();}
  }
  avatar.onclick=()=>accountMenu(accountPanel.hidden);
  document.addEventListener('pointerdown',event=>{
    if(!accountPanel.hidden&&!corner.contains(event.target))accountMenu(false);
  });
  document.addEventListener('focusin',event=>{
    if(!accountPanel.hidden&&!corner.contains(event.target))accountMenu(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!accountPanel.hidden){accountMenu(false);avatar.focus();}
  });
  function returnToLogin(){
    if(controller||testing||verifying)return;
    $('forgetApi').click();
    switchMode(false);
    selectEntry(false);
    showPage(false);
  }
  $('backLogin').onclick=returnToLogin;
  document.querySelector('.brand').onclick=event=>{
    event.preventDefault();
    if(!token&&personal)returnToLogin();
    else window.scrollTo({top:0});
  };
  $('showPass').onclick=()=>{
    const show=$('password').type==='password';
    for(const el of [$('password'),$('repeatPass')])el.type=show?'text':'password';
    $('showPass').textContent=show?'隐藏密码':'显示密码';
    $('showPass').setAttribute('aria-pressed',String(show));
  };
  function showPage(work){
    if($('password').type==='text')$('showPass').onclick();
    $('backLogin').hidden=!work||!!token;
    $('groupMode').textContent=token?'组内模型':'登录使用组内模型';
    try{
      if(work&&!token)sessionStorage.setItem('guestMode','1');
      else sessionStorage.removeItem('guestMode');
    }catch{}
    if(work){$('analyze').open=false;activeSection('#input');}
    accountMenu(false);corner.hidden=!work||!token;
    if(!work){
      personal=false;modes.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===0)));
      $('personalPanel').hidden=$('personalModel').hidden=true;
      $('groupNote').hidden=$('groupContext').hidden=false;
    }
    $('entryPage').hidden=work;$('workspace').hidden=!work;
    document.body.classList.toggle('entry',!work);
    document.title=work?'实验室安全分析工作台':'登录与注册 · 实验室安全分析工作台';
    if(work)$('groupPanel').insertBefore($('accountMsg'),$('quota'));
    else $('entryStatus').append($('accountMsg'));
    history.replaceState(null,'',work?'#workspace':'#login');
    window.scrollTo({top:0,behavior:'instant'});
  }
  function signOut(){
    token='';verified=false;isAdmin=false;reports.clear();resetArk();
    panel.reset();teamId='default';currentUser=teamName='';hasArk=false;
    endpoint.value=modelId.value=apiKey.value='';jsonMode.checked=true;testMessage();
    $('adminPanel').close();$('adminStatus').textContent='';$('adminCap').value='';
    $('users').replaceChildren();$('openAdmin').hidden=$('profile').hidden=true;$('signIn').hidden=false;
    plan.value='step-5,deepseek-v4-pro';preset();catalog();$('signIn').reset();$('changePassword').reset();$('changeBox').open=false;
    delete $('quota').dataset.balance;
    showSaved();$('quota').textContent='登录后查看每日额度，北京时间零点重置。';$('accountMsg').textContent='';
    $('clear').click();setStatus('请登录组内账号。');selectEntry(false);showPage(false);
  }
  async function act(fn){
    if(controller||testing||verifying)return;
    if($('adminPanel').open)$('adminStatus').textContent='处理中…';
    verifying=true;updateRunState();$('accountMsg').textContent='处理中…';showError('');
    try{await fn();if($('accountMsg').textContent==='处理中…')$('accountMsg').textContent='';}
    catch(e){$('accountMsg').textContent=e.name==='TimeoutError'?'请求超时，请重试。':e.message;}
    finally{
      if($('adminPanel').open){
        $('adminStatus').textContent=$('accountMsg').textContent;
        $('accountMsg').textContent='';
      }
      verifying=false;updateRunState();
    }
  }
  function renderUsers({users,adminLimit}){
    $('adminCap').value=adminLimit;
    const offset=$('users').scrollTop;
    $('users').replaceChildren();
    if(!users.length)$('users').textContent='暂无申请或其他组员。';
    for(const u of users){
      const row=document.createElement('div'),label=document.createElement('span'),btn=document.createElement('button');
      row.className='memberRow';label.textContent=u.name+' · '+(u.pending?'申请加入':u.allowed?'已加入':'未授权')+' · '+new Date(u.created).toLocaleString('zh-CN');
      btn.className='btn '+(u.allowed?'btn-secondary':'btn-primary');btn.textContent=u.allowed?'移出小组':u.pending?'批准加入':'授权加入';
      btn.onclick=()=>act(async()=>{
        renderUsers(await request('permission',{target:u.name,allow:!u.allowed}));
        $('accountMsg').textContent=u.name+(u.allowed?' 已撤销授权。':' 已获组内模型权限。');
      });
      const controls=document.createElement('div'),input=document.createElement('input'),save=document.createElement('button');
      controls.className='limitControls';input.type='number';input.min='0';input.max='1000';input.step='1';
      input.setAttribute('aria-label',u.name+' 每日上限');input.value=u.daily_limit;
      save.className='btn btn-secondary';save.textContent='保存额度';
      save.onclick=()=>act(async()=>{
        const limit=input.valueAsNumber;
        if(!Number.isInteger(limit)||limit<0||limit>1000)throw Error('请输入 0 至 1000 的整数。');
        renderUsers(await request('limit',{target:u.name,limit}));
        $('accountMsg').textContent=u.name+' 每日上限已设为 '+limit+' 次。';
      });
      controls.append('今日已用 '+u.used+' 次 · 剩余 '+Math.max(0,u.daily_limit-u.used)+' 次 · 每日上限',input,save);
      row.append(label,btn);
      if(u.pending){
        const reject=document.createElement('button');
        reject.type='button';reject.className='btn btn-secondary';reject.textContent='拒绝';
        reject.onclick=()=>act(async()=>{renderUsers(await request('permission',{target:u.name,allow:false}));});
        row.append(reject);
      }
      row.append(controls);$('users').append(row);
    }
    $('users').scrollTop=offset;
  }
  const panel=window.createTeamPanel({
    request,current:()=>({id:teamId,name:teamName,admin:isAdmin,allowed:verified,user:currentUser}),
    photo:(id,index)=>groupRequest('record-photo',{id,index},AbortSignal.timeout(60000)),
    choose:async id=>{
      if(controller||verifying||arkBusy)throw Error('请等待当前任务结束后再切换。');
      verifying=true;updateRunState();
      try{await refresh(id);}finally{verifying=false;updateRunState();}
    }
  });
  for(const [button,tab] of [['openTeams','teams'],['newTeam','create'],['teamHistory','records'],['teamKeys','keys']]){
    $(button).onclick=()=>panel.open(tab);
  }
  async function refresh(id=teamId){
    const u=await request('me',{team:id});
    if(id!==teamId&&!u.allowed)throw Error('尚未加入这个小组。');
    const change=id!==teamId;
    if(change&&currentUser){
      resetArk();$('clear').click();$('users').replaceChildren();$('adminCap').value='';
    }
    teamId=id;teamName=u.teamName;currentUser=u.name;isAdmin=u.admin;verified=u.allowed;hasArk=false;
    $('profile').hidden=false;$('signIn').hidden=true;$('openAdmin').hidden=!isAdmin;
    $('teamHistory').hidden=$('teamPrivacy').hidden=!verified;
    $('teamKeys').hidden=!isAdmin||id==='default';
    avatar.title=u.name+' · 账号与小组';
    $('activeTeam').textContent=verified?teamName:'尚未加入小组';
    $('sharingHint').textContent=verified?'提交后，本组成员可查看和下载原图、报告及视频。':'点击右上角头像，创建小组或申请加入。';
    $('adminTitle').textContent=teamName+' · 入组审批与额度';
    $('identity').textContent=u.name+' · '+(verified?teamName+(isAdmin?' · 管理员':' · 组员'):'请选择或创建小组');
    delete $('quota').dataset.balance;
    $('quota').textContent='';
    setStatus(verified?'当前小组 · '+teamName:'创建小组或申请加入，也可切换到个人 API。');
    if(!verified){
      reports.clear();resetReport();resetArk();catalog([]);
      $('quota').textContent='点击「小组列表与申请」查看审核状态。';
    }else{
      const data=await request('check');catalog(data.enabled);hasArk=!!data.ark;
      try{localStorage.setItem('labTeam:'+u.name,id);}catch{}
    }
    syncArk();
  }
  $('saveAdmin').onclick=()=>act(async()=>{
    const limit=$('adminCap').valueAsNumber;
    if(!Number.isInteger(limit)||limit<0||limit>1000)throw Error('请输入 0 至 1000 的整数。');
    renderUsers(await request('limit',{target:currentUser,limit}));
    await request('check');
    $('accountMsg').textContent='管理员本人的每日上限已设为 '+limit+' 次。';
  });
  async function finishLogin(result){
    if(!result.token)throw Error('登录失败，请稍后重试。');
    token=result.token;$('signIn').reset();showPage(true);
    $('profile').hidden=false;$('signIn').hidden=true;
    const user=await request('me');
    const {teams}=await request('teams');
    let prior;
    try{prior=localStorage.getItem('labTeam:'+user.name);}catch{}
    const joined=teams.filter(t=>['owner','member'].includes(t.state));
    await refresh(joined.find(t=>t.id===prior)?.id||joined[0]?.id||'default');
  }
  $('quickLogin').onclick=()=>act(async()=>{
    if(!savedDevice||Date.now()>=savedDevice.expires){await clearSaved();throw Error('本机登录已到期，请输入密码。')}
    await finishLogin(await deviceRequest('resume'));
  });
  $('forgetDevice').onclick=()=>act(async()=>{
    try{await deviceRequest('forget')}finally{await clearSaved()}
    $('accountMsg').textContent='已清除本机快捷登录。';
  });
  const enter=route=>act(async()=>{
    const name=$('username').value.trim(),password=$('password').value;
    if(!/^[a-zA-Z0-9_]{3,32}$/.test(name)||password.trim().length<12)throw Error('请核对用户名格式，密码至少 12 位。');
    if(route==='register'&&password!==$('repeatPass').value)throw Error('两次输入的密码不一致。');
    const remember=$('remember').checked;
    let pair,publicKey;
    if(remember){
      try{
        pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
        publicKey=encode64(await crypto.subtle.exportKey('raw',pair.publicKey));
      }catch{throw Error('此浏览器无法使用快捷登录。请取消勾选后继续。')}
    }
    const result=await request(route,{name,password,publicKey});
    if(savedDevice&&(remember||savedDevice.name===name.toLowerCase())){
      try{await deviceRequest('forget')}catch{}
      await clearSaved();
    }
    let warning='';
    if(remember){
      try{
        if(!result.device)throw Error();
        const record={...result.device,key:pair.privateKey};
        await deviceStore('set',record);savedDevice=record;
      }catch{warning='登录成功，但本机未能保存快捷登录。'}
    }
    await finishLogin(result);
    if(warning)$('accountMsg').textContent=warning;
  });
  for(const input of $('signIn').querySelectorAll('input')){
    input.addEventListener('invalid',()=>input.setAttribute('aria-invalid','true'));
    input.addEventListener('input',()=>input.removeAttribute('aria-invalid'));
  }
  $('signIn').onsubmit=e=>{e.preventDefault();enter(registering?'register':'login')};
  $('register').onclick=()=>selectEntry(true);
  $('loginTab').onclick=()=>selectEntry(false);
  $('guest').onclick=()=>{$('signIn').reset();selectEntry(false);switchMode(true);showPage(true)};
  let resumeGuest=false;
  try{resumeGuest=sessionStorage.getItem('guestMode')==='1'&&location.hash!=='#login';}catch{}
  showPage(false);
  $('logout').onclick=()=>act(async()=>{try{await request('logout')}finally{signOut()}});
  $('refreshUser').onclick=()=>act(refresh);
  function loadMembers(){
    return act(async()=>{
      $('saveAdmin').hidden=true;
      $('adminCap').value='';
      $('users').replaceChildren();
      renderUsers(await request('members'));
      $('saveAdmin').hidden=false;
    });
  }
  $('openAdmin').onclick=()=>{
    if(!isAdmin||verifying||controller)return;
    $('adminPanel').showModal();
    loadMembers();
  };
  $('closeAdmin').onclick=()=>$('adminPanel').close();
  $('reloadUsers').onclick=loadMembers;
  $('changePassword').onsubmit=e=>{e.preventDefault();act(async()=>{
    await request('password',{password:$('currentPass').value,next:$('nextPass').value});
    if(savedDevice&&$('identity').textContent.startsWith(savedDevice.name+' ·'))await clearSaved();
    signOut();$('accountMsg').textContent='密码已修改，请重新登录。';
  })};

  const vision=window.LabVision;
  const CATEGORIES=vision.categories;
  const controls=[$('loadDemo'),plan,...picks,depthSel,$('chemFocus'),$('chemList'),$('clearChemList'),$('scope'),...vision.fields.map($)];
  let generation=0, lastRun=null;
  const reports=new Map();
  async function reportKey(items,model,depth,scope,conditions){
    if(!$('reuse').checked||!globalThis.crypto?.subtle)return null;
    const hashes=await Promise.all(items.map(async item=>{
      if(!item.digest)item.digest=item.file.arrayBuffer().then(buffer=>crypto.subtle.digest('SHA-256',buffer))
        .then(digest=>Array.from(new Uint8Array(digest)).join('.'));
      return item.digest;
    }));
    return JSON.stringify([hashes,model,depth,scope,conditions,items.map(item=>item.region||null)]);
  }
  function presentReport(data,run){
    // Keep model observations intact and attach the same verification note to both exports.
    const labelNote='瓶签文字可能误读。请逐瓶对照原标签和台账核实品名、化学式，再单独核对瓶口是否封闭。不要仅凭识图结果判断相容性。';
    data={...data,findings:data.findings.map(f=>{
      if(f.category!=='化学品管理'||!/(?:瓶|试剂|标签|化学式|溶剂|药品)/.test(f.evidence)||
         f.condition_note?.includes(labelNote))return f;
      return {...f,condition_note:[f.condition_note,labelNote].filter(Boolean).join(' ')};
    })};
    lastResult=data;lastRun=run;render(data);updateShot();
    rawEl.textContent=JSON.stringify(data,null,2);rawEl.style.display='none';$('download').disabled=false;
  }
  const runLabel=runBtn.innerHTML;
  function resetReport(){
    invalidateResult(); lastRun=null;
    if(!controller && images.length)setStatus('输入已更改，点击开始分析。');
  }
  for(const el of controls)el.addEventListener(el.id==='scope'?'input':'change', resetReport);

  function setStatus(t){statusEl.textContent=t;}
  function showError(t){errorEl.textContent=t;errorEl.style.display=t?'block':'none';}
  function renderEmpty(){
    updateShot();
    resultEl.classList.remove('is-loading');
    resultEl.classList.add('placeholder');
    resultEl.innerHTML='<div class="empty-state"><div class="empty-visual"><span class="ring"></span><span class="ring"></span><span class="ring"></span><span class="core"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.4c0 4.5 3.2 7.7 7.5 9.6 4.3-1.9 7.5-5.1 7.5-9.6V6L12 3Z"/><path d="m9 12 2 2 4-4"/></svg></span></div><h3>等待分析素材</h3><p>上传现场图片并开始分析后，六类风险的判断依据与处置建议会显示在这里。</p></div>';
  }
  function updateSummary(){
    const depth=depthSel.selectedOptions[0].textContent.split(' · ')[0];
    const mode=personal?'个人 API':verified?modelNames(modelList())||'未配置识图模型':'组内模型';
    $('setupLabel').textContent=mode+' · '+depth;
    $('quickQuota').textContent=personal?'个人 API':verified&&$('quota').dataset.balance?'今日剩余 '+$('quota').dataset.balance+' 次':'';
    $('usageNote').textContent=personal?
      (endpoint.value.trim()&&apiKey.value.trim()&&modelId.value.trim()?'使用个人 API 计费。':'请展开分析设置，填写个人接口、模型和密钥。'):
      verified?teamName+' · 每次提交扣 1 次，原图和结果对组员可见。':'点击右上角头像创建小组或申请加入，也可在分析设置使用个人 API。';
  }
  function updateRunState(){
    syncScan();
    updateSummary();
    runBtn.setAttribute('aria-busy',String(!!controller));
    $('backLogin').disabled=!!controller||verifying||testing;
    const ready=images.length>0 && images.every(function(item){return item.status==='ready';});
    const configured=personal?!!(endpoint.value.trim()&&apiKey.value.trim()&&modelId.value.trim()):verified&&!!picks[0].value;
    runBtn.disabled=controller?false:!(ready&&configured&&!testing&&!verifying);
    filesInput.disabled=!!controller;replaceInput.disabled=!!controller;$('reuse').disabled=!!controller;
    for(const el of controls) el.disabled=!!controller;
    const busy=!!controller||verifying||testing;
    for(const el of modes)el.disabled=busy;
    for(const el of document.querySelectorAll('#entryPage input,#entryPage button'))el.disabled=busy;
    for(const el of [...personalFields,$('testApi'),$('forgetApi')])el.disabled=busy||!personal;
    for(const el of document.querySelectorAll('#groupPanel button,#groupPanel input,#adminPanel button,#adminPanel input'))el.disabled=busy;
    dropZone.classList.toggle('is-busy',!!controller);dropZone.setAttribute('aria-disabled',controller?'true':'false');
  }

  function updateDepthNotice(){
    const depth=depthSel.value;
    $('depthNotice').classList.toggle('warn',depth==='deep');
    updateSummary();
    $('depthNotice').querySelector('span').textContent='整图长边上限 '+vision.profiles[depth].edge+' 像素。'+
      (depth==='fast'?'横图优先检查台面和地面，竖图分上下查看。':'单张高清图可加看搁架或画面中部。')+'上传后可框选细节。';
    updateViews();
  }
  const regions=()=>images.map(item=>item.region||null);
  const freeSlots=()=>4-images.length-regions().filter(Boolean).length;
  function updateViews(){
    const hint=$('viewHint');
    if(!images.length||images.some(item=>item.status!=='ready')){hint.textContent='';return;}
    const views=vision.viewsFor(images,depthSel.value,true,regions());
    const manual=views.filter(v=>v.manual).length,auto=views.length-images.length-manual;
    const counts=[images.length+' 张整图'];
    if(manual)counts.push(manual+' 个框选区域');
    if(auto)counts.push(auto+' 个自动放大区域');
    hint.textContent=counts.join(' · ')+'。'+(images.length===4?'已用满 4 个视图，移除一张可框选细节。':
      '整图和局部在同一请求中识别。'+(images.some(i=>Math.min(i.width,i.height)<480)?'图片较小，建议补拍清晰近景。':''));
  }

  const dialog=$('regionDialog'),stage=$('regionStage'),selection=$('regionBox');
  let editing=null,draft=null,anchor=null;
  const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
  function selectRegion(cx,cy,w,h){
    w=clamp(w,0.05,1);h=clamp(h,0.05,1);
    draft=[clamp(cx-w/2,0,1-w),clamp(cy-h/2,0,1-h),w,h];
    const [left,top,width,height]=draft.map(n=>n*100+'%');
    Object.assign(selection.style,{left,top,width,height});
    const pw=Math.round(w*editing.width),ph=Math.round(h*editing.height);
    const guide=matchMedia('(pointer: coarse)').matches?'轻点重新定位，拖动可重新框选。':'可用方向键移动，按 + 或 − 调整大小。';
    $('regionHelp').textContent=pw+' × '+ph+' 像素 · '+(Math.min(pw,ph)<96?'区域较小，建议多留一些周边或补拍近景。':guide);
  }
  function openRegion(item,index){
    if(controller||!images.includes(item)||item.status!=='ready'||(!item.region&&freeSlots()<=0))return;
    editing=item;anchor=null;
    $('regionTitle').textContent='图 '+(index+1)+' · 框选重点区域';
    $('regionImage').src=item.dataUrl;
    $('regionReset').hidden=!item.region;
    const [x,y,w,h]=item.region||[0.3,0.3,0.4,0.4];
    selectRegion(x+w/2,y+h/2,w,h);
    dialog.showModal();stage.focus({preventScroll:true});
  }
  function point(event){
    const rect=stage.getBoundingClientRect();
    return [clamp((event.clientX-rect.left)/rect.width,0,1),clamp((event.clientY-rect.top)/rect.height,0,1)];
  }
  stage.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    stage.setPointerCapture(e.pointerId);anchor=point(e);
    selectRegion(...anchor,0.32,0.32);
  };
  stage.onpointermove=e=>{
    if(!anchor||!stage.hasPointerCapture(e.pointerId))return;
    const [x,y]=point(e),[a,b]=anchor,w=Math.abs(x-a),h=Math.abs(y-b);
    if(w>0.02||h>0.02)selectRegion((x+a)/2,(y+b)/2,w,h);
  };
  stage.onlostpointercapture=()=>{anchor=null;};
  stage.onkeydown=e=>{
    const move={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]};
    const factor=['+','='].includes(e.key)?1.15:e.key==='-'?1/1.15:1;
    if(!move[e.key]&&factor===1)return;
    e.preventDefault();
    const [dx,dy]=move[e.key]||[0,0],[x,y,w,h]=draft;
    selectRegion(x+w/2+dx*0.02,y+h/2+dy*0.02,w*factor,h*factor);
  };
  function finishRegion(region){
    if(!editing||controller||!images.includes(editing))return;
    editing.region=region;editing.detailCache=null;dialog.close();
    showError('');resetReport();renderThumbs();
    setStatus(region?'已加入重点区域，将与整图一起识别。':'已恢复自动取景。');
  }
  $('regionSave').onclick=()=>finishRegion(draft);
  $('regionReset').onclick=()=>finishRegion(null);
  $('regionCancel').onclick=()=>dialog.close();
  dialog.onclose=()=>{if(!dialog.open){editing=null;anchor=null;$('regionImage').removeAttribute('src');}};

  function updateDropText(){
    if(!images.length){dropText.textContent='点击选择、拖入图片 / 文件夹，或 Ctrl+V 粘贴';return;}
    const ready=images.filter(function(item){return item.status==='ready';}).length;
    dropText.textContent='已添加 '+images.length+' 张图片'+(ready<images.length?'（'+ready+' 张可分析）':'');
  }

  function invalidateResult(){
    lastResult=null;lastRun=null;rawEl.textContent='';rawEl.style.display='none';$('download').disabled=true;renderEmpty();
  }

  let scanWorker=null,scanBatch=[],scanHits=[],scanTimer;
  function stopScan(message=''){
    clearTimeout(scanTimer);
    scanWorker?.terminate();
    scanWorker=null;
    scanBatch=[];scanHits=[];
    $('localScan').textContent='本机筛查容器';
    $('scanNote').textContent=message;
    $('applyScan').hidden=true;
  }
  function syncScan(){
    const ready=images.length>0&&images.every(item=>item.status==='ready');
    if(scanBatch.length&&(!ready||scanBatch.length!==images.length||
        scanBatch.some((file,i)=>images[i].file!==file)||controller&&scanWorker))stopScan();
    $('localScan').disabled=!ready||!!controller;
    $('applyScan').disabled=!!controller;
  }
  $('localScan').onclick=()=>{
    if(scanWorker){stopScan('已停止筛查。');return;}
    if(controller||!images.length||images.some(item=>item.status!=='ready'))return;
    stopScan('正在加载本机模型…');
    scanBatch=images.map(item=>item.file);
    const failed=()=>stopScan('筛查未完成。请检查网络或使用新版桌面浏览器，也可直接勾选专项复查。');
    try{
      const worker=scanWorker=new Worker('./local-v02/screen.mjs',{type:'module'});
      $('localScan').textContent='停止筛查';
      scanTimer=setTimeout(failed,180000);
      worker.onerror=()=>{if(worker===scanWorker)failed();};
      worker.onmessage=({data})=>{
        if(worker!==scanWorker)return;
        if(data.failed)return failed();
        if(!data.hits){
          $('scanNote').textContent='本机筛查中 · '+(data.index+1)+' / '+scanBatch.length;
          return;
        }
        clearTimeout(scanTimer);
        worker.terminate();scanWorker=null;
        scanHits=data.hits;
        $('localScan').textContent='重新筛查';
        $('scanNote').textContent=scanHits.length?'图 '+scanHits.join('、')+' 可能有容器。建议核对瓶签和瓶口，不能据此认定违规。':'未筛出明显容器，仍需人工核对。';
        $('applyScan').hidden=!scanHits.length;
      };
      worker.postMessage(scanBatch);
    }catch{failed();}
  };
  $('applyScan').onclick=()=>{
    syncScan();
    if(controller||!scanHits.length)return;
    images.forEach((item,i)=>item.scanFile=scanHits.includes(i+1)?item.file:null);
    $('chemFocus').checked=true;
    $('applyScan').hidden=true;
    $('scanNote').textContent='';
    screeningNote();resetReport();updateRunState();
  };
  let bottleHashes=null, listVersion=0;
  const matched=()=>images.flatMap((item,i)=>(item.scanFile===item.file||bottleHashes?.has(item.bottleHash))?[i+1]:[]);
  $('chemFocus').addEventListener('change',screeningNote);
  function screeningNote(){
    const hit=matched();
    $('chemStatus').textContent=(hit.length||bottleHashes)?(hit.length?($('chemFocus').checked?'已加入专项复查，优先核对图 ':'勾选专项复查可优先核对图 ')+hit.join('、')+' 的瓶签和瓶口。仅作线索。':'当前图片未匹配。仍须核对现场。'):'';
  }
  function forgetList(){
    stopScan();images.forEach(item=>item.scanFile=null);
    listVersion++;bottleHashes=null;$('chemList').value='';screeningNote();resetReport();
  }
  $('clearChemList').onclick=forgetList;
  $('chemList').addEventListener('change',async()=>{
    const file=$('chemList').files[0];if(!file)return;
    const version=++listVersion;bottleHashes=null;screeningNote();resetReport();
    try{
      if(file.size>2000000||!crypto.subtle||!images.length||images.some(x=>x.status!=='ready'))throw Error();
      const list=JSON.parse(await file.text());
      await applyBottleList(list,version);
    }catch{
      if(version===listVersion){$('chemList').value='';$('chemStatus').textContent='请先添加原图，等图片读取完成后导入本机生成的清单。';}
    }
  });
  async function applyBottleList(list,version){
      if(list.format!=='lab-bottle-1'||!Array.isArray(list.hits)||!list.hits.every(h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h)))throw Error();
      const batch=[...images];
      await Promise.all(batch.map(async item=>{
        const hash=await crypto.subtle.digest('SHA-256',await (item.sourceFile||item.original||item.file).arrayBuffer());
        item.bottleHash=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
      }));
      if(version!==listVersion)return;
      if(controller||batch.length!==images.length||batch.some(item=>!images.includes(item)))throw Error();
      bottleHashes=new Set(list.hits);screeningNote();resetReport();
  }

  $('loadDemo').onclick=async()=>{
    if(controller)return;
    if(images.length){
      $('chemStatus').textContent='请先移除当前图片，再载入 4 张示例照片。';
      return;
    }
    const version=++listVersion;
    $('chemStatus').textContent='正在载入示例…';
    try{
      const response=await fetch('./bottle-demo.json?v=1');
      if(!response.ok)throw Error();
      const demo=await response.json();
      if(version!==listVersion||images.length||controller)return;
      const files=demo.photos.map(photo=>{
        const bytes=Uint8Array.from(atob(photo.jpeg),c=>c.charCodeAt(0));
        return new File([bytes],photo.name,{type:'image/jpeg'});
      });
      $('chemList').value='';
      bottleHashes=null;
      await addFiles(files,true);
      if(version!==listVersion)return;
      if(images.length!==4||images.some(item=>item.status!=='ready'||!files.includes(item.file)))throw Error();
      await applyBottleList(demo,version);
    }catch{
      if(version===listVersion)$('chemStatus').textContent='示例载入未完成，请清空图片后重试。';
    }
  };

  function chemistryTarget(){
    const hits=matched();
    if(!$('chemFocus').checked)return '';
    const which=hits.length?'优先图'+hits.join('、'):'全部图片';
    return which+'，逐瓶核对瓶签原文和盖体。对照整图与局部的字母大小写、数字及下标，有歧义只记可读片段并待核验。区分独立盖体与裸露瓶口，留意漏斗或管线周围空隙、试剂瓶叠放及标签破损。普通烧杯敞口不单独报警。';
  }
  async function turnPhoto(item){
    if(controller||item.status!=='ready')return;
    item.original ||= item.file;
    const turns=((item.turns||0)+1)%4;
    const source=URL.createObjectURL(item.original);
    item.status='loading';resetReport();renderThumbs();
    try{
      const img=new Image();img.src=source;await img.decode();
      const canvas=document.createElement('canvas'),scale=Math.min(1,4096/Math.max(img.width,img.height));
      const w=Math.round(img.width*scale),h=Math.round(img.height*scale);
      canvas.width=turns%2?h:w;canvas.height=turns%2?w:h;
      const ctx=canvas.getContext('2d');ctx.translate(canvas.width/2,canvas.height/2);
      ctx.rotate(turns*Math.PI/2);ctx.drawImage(img,-w/2,-h/2,w,h);
      const blob=turns?await new Promise(done=>canvas.toBlob(done,'image/png')):item.original;
      if(!images.includes(item))return;
      if(!blob)throw Error();
      if(item.region){
        const [x,y,rw,rh]=item.region;
        item.region=[Math.max(0,1-y-rh),x,rh,rw];
      }
      item.turns=turns;item.digest=null;item.file=blob;
      await loadItem(item);
    }catch{
      if(images.includes(item)){item.status='ready';renderThumbs();showError('旋转失败，请选择较小的图片。');}
    }finally{URL.revokeObjectURL(source);}
  }
  function renderThumbs(){
    syncScan();
    screeningNote();
    thumbsEl.innerHTML='';
    images.forEach(function(item,index){
      const card=document.createElement('div');
      card.className='thumb-item'+(item.status==='error'?' has-error':'');card.draggable=!controller;card.dataset.index=String(index);
      const preview=document.createElement('div');preview.className='thumb-preview';
      if(item.dataUrl){const img=document.createElement('img');img.src=item.dataUrl;img.alt=item.name;preview.appendChild(img);}
      const badge=document.createElement('span');badge.className='thumb-index';badge.textContent=String(index+1);preview.appendChild(badge);
      if(item.status!=='ready'){
        const overlay=document.createElement('div');overlay.className='thumb-status'+(item.status==='error'?' is-error':'');
        if(item.status==='loading'){
          const spinner=document.createElement('span');spinner.className='thumb-spinner';overlay.appendChild(spinner);
          const text=document.createElement('span');text.textContent='正在读取…';overlay.appendChild(text);
        }else{
          const text=document.createElement('span');text.textContent=item.error||'读取失败';overlay.appendChild(text);
          const retry=document.createElement('button');retry.className='thumb-retry';retry.type='button';retry.textContent='重试此张';retry.disabled=!!controller;
          retry.addEventListener('click',function(){loadItem(item);});overlay.appendChild(retry);
        }
        preview.appendChild(overlay);
      }
      card.appendChild(preview);
      const info=document.createElement('div');info.className='thumb-info';
      const name=document.createElement('span');name.className='thumb-name';name.textContent=item.name;name.title=item.name;info.appendChild(name);
      if(item.status==='ready'&&(item.region||freeSlots()>0)){
        const focus=document.createElement('button');focus.type='button';
        focus.className='detail-btn'+(item.region?' on':'');focus.disabled=!!controller;
        focus.textContent=item.region?'已框选 · 调整区域':'框选重点区域';
        focus.setAttribute('aria-label','图 '+(index+1)+' '+focus.textContent);
        focus.onclick=()=>openRegion(item,index);info.appendChild(focus);
        const turn=document.createElement('button');turn.type='button';turn.className='detail-btn turn-photo';
        turn.textContent='↻ 右转 90°';turn.disabled=!!controller;
        turn.setAttribute('aria-label','图 '+(index+1)+' 向右旋转90度');turn.onclick=()=>turnPhoto(item);info.appendChild(turn);
      }
      const actions=document.createElement('div');actions.className='thumb-actions';const disabled=!!controller;
      const left=document.createElement('button');left.type='button';left.textContent='←';left.title='前移';left.disabled=disabled||index===0;
      left.addEventListener('click',function(){moveImage(index,index-1);});
      const right=document.createElement('button');right.type='button';right.textContent='→';right.title='后移';right.disabled=disabled||index===images.length-1;
      right.addEventListener('click',function(){moveImage(index,index+1);});
      const replace=document.createElement('button');replace.type='button';replace.textContent='替换';replace.disabled=disabled;
      replace.addEventListener('click',function(){replaceIndex=index;replaceInput.click();});
      const del=document.createElement('button');del.type='button';del.textContent='删除';del.className='danger';del.disabled=disabled;
      del.addEventListener('click',function(){releaseItem(item);images.splice(index,1);invalidateResult();renderThumbs();});
      actions.appendChild(left);actions.appendChild(right);actions.appendChild(replace);actions.appendChild(del);info.appendChild(actions);card.appendChild(info);
      card.addEventListener('dragstart',function(event){
        if(controller){event.preventDefault();return;}
        dragIndex=index;event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(index));card.classList.add('dragging');
      });
      card.addEventListener('dragover',function(event){
        if(dragIndex===null)return;event.preventDefault();event.dataTransfer.dropEffect='move';card.classList.add('drag-over');
      });
      card.addEventListener('dragleave',function(){card.classList.remove('drag-over');});
      card.addEventListener('drop',function(event){
        event.preventDefault();event.stopPropagation();card.classList.remove('drag-over');
        if(dragIndex===null||dragIndex===index)return;
        const moved=images.splice(dragIndex,1)[0];images.splice(index,0,moved);dragIndex=null;invalidateResult();renderThumbs();
      });
      card.addEventListener('dragend',function(){dragIndex=null;renderThumbs();});
      thumbsEl.appendChild(card);
    });
    updateDropText();updateRunState();updateViews();syncFrame();
  }

  function moveImage(from,to){
    if(controller||from===to||from<0||to<0||from>=images.length||to>=images.length)return;
    const item=images.splice(from,1)[0];images.splice(to,0,item);invalidateResult();renderThumbs();
  }

  function releaseItem(item){
    item.loadToken++;
    if(item.dataUrl)URL.revokeObjectURL(item.dataUrl);
    item.dataUrl='';item.imageCache=item.detailCache=null;
  }
  const maxSourceBytes=100*1024*1024;
  async function compatiblePhoto(file){
    const b=new Uint8Array(await file.slice(0,512).arrayBuffer());
    const header=String.fromCharCode(...b);
    let type='';
    if(b[0]===255&&b[1]===216&&b[2]===255)type='image/jpeg';
    else if([137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v))type='image/png';
    else if(header.startsWith('RIFF')&&header.slice(8,12)==='WEBP')type='image/webp';
    else if(/<svg[\s>]/i.test(header))type='image/svg+xml';
    // Leave unknown types unlabelled so the browser can sniff the bytes.
    const source=file.type===type?file:file.slice(0,file.size,type);
    if(file.size<=20*1024*1024){
      if(type==='image/png')return source;
      if(type==='image/webp'&&b.length>=24&&new DataView(b.buffer).getUint32(4,true)+8===file.size)return source;
      if(type==='image/jpeg'){
        try{return await uploadPhoto(source);}
        catch{/* Re-encode a decodable JPEG with an incomplete trailer. */}
      }
    }
    const url=URL.createObjectURL(source);
    try{
      const img=new Image();img.src=url;await img.decode();
      const w=img.naturalWidth,h=img.naturalHeight;
      if(!w||!h)throw Error();
      const canvas=document.createElement('canvas');
      for(let edge=4096;edge>=1024;edge/=2){
        const scale=Math.min(1,edge/Math.max(w,h));
        canvas.width=Math.max(1,Math.round(w*scale));
        canvas.height=Math.max(1,Math.round(h*scale));
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const result=await new Promise(done=>canvas.toBlob(done,'image/jpeg',0.94));
        if(result&&result.size<=20*1024*1024)return result;
      }
      throw Error();
    }finally{URL.revokeObjectURL(url);}
  }
  async function loadItem(item){
    if(!item||!item.file||controller)return;
    releaseItem(item);
    const token=item.loadToken;
    item.status='loading';item.error='';
    try{
      if(!item.original){
        item.sourceFile ||= item.file;
        const photo=await compatiblePhoto(item.sourceFile);
        if(token!==item.loadToken)return;
        item.file=photo;
      }
      item.dataUrl=URL.createObjectURL(item.file);
      const img=new Image();img.src=item.dataUrl;
      await img.decode();
      if(token!==item.loadToken)return;
      item.width=img.naturalWidth;item.height=img.naturalHeight;
      if(!item.width||!item.height)throw new Error('图片尺寸异常');
      item.status='ready';
      // Encode while the user fills in the conditions. Only the selected size is retained.
      vision.prepare(item,depthSel.value,null).catch(()=>{});
    }catch(e){
      if(token!==item.loadToken)return;
      releaseItem(item);item.status='error';item.error='浏览器无法读取或转换，请另存为 JPG 或 PNG';
    }
    renderThumbs();
  }

  function addFiles(fileList,demo=false){
    if(controller)return;
    showError('');const files=Array.from(fileList||[]).filter(function(f){return f&&f.size>=0;});
    if(!files.length){showError('没有找到可添加的图片文件。');return;}
    const slots=freeSlots();
    if(slots<=0){showError('整图与框选区域合计最多 4 个。请先取消框选或移除一张图片。');return;}
    const accepted=[];let tooLarge=0;
    for(const f of files){
      if(f.type&&!f.type.startsWith('image/')&&!/\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|svg|tiff?|ico)$/i.test(f.name)&&f.type!=='application/octet-stream')continue;
      if(f.size>maxSourceBytes){tooLarge++;continue;}
      if(accepted.length>=slots)break;
      accepted.push(f);
    }
    const notes=[];
    if(tooLarge)notes.push('已忽略 '+tooLarge+' 个超过 100 MB 的文件');
    if(files.length>slots&&accepted.length===slots)notes.push('整图和框选共用 4 个视图，超出部分未添加');
    if(notes.length)showError(notes.join('；')+'。');
    if(!accepted.length){if(!notes.length)showError('请选择图片文件。');updateRunState();return;}
    const newItems=accepted.map(function(file){return {demo,id:++imageSeq,name:file.name||'粘贴图片',file:file,dataUrl:'',status:'loading',error:'',loadToken:0};});
    invalidateResult();images.push.apply(images,newItems);renderThumbs();return Promise.all(newItems.map(loadItem));
  }

  async function filesFromDataTransfer(dt){
    const items=Array.from(dt.items||[]);const entries=[];
    items.forEach(function(item){if(item.webkitGetAsEntry){const entry=item.webkitGetAsEntry();if(entry)entries.push(entry);}});
    if(!entries.length)return Array.from(dt.files||[]);
    async function walk(entry){
      if(entry.isFile)return new Promise(function(resolve,reject){entry.file(resolve,reject);}).then(function(f){return [f];});
      if(entry.isDirectory){
        const reader=entry.createReader();const out=[];
        while(true){const batch=await new Promise(function(resolve,reject){reader.readEntries(resolve,reject);});if(!batch.length)break;for(const child of batch){out.push.apply(out,await walk(child));}}
        return out;
      }
      return [];
    }
    const groups=await Promise.all(entries.map(walk));const out=[];
    groups.forEach(function(g){out.push.apply(out,g);});return out;
  }

  filesInput.addEventListener('change',function(){const files=Array.from(filesInput.files||[]);filesInput.value='';addFiles(files);});
  replaceInput.addEventListener('change',function(){
    const file=replaceInput.files&&replaceInput.files[0];replaceInput.value='';
    if(!file||replaceIndex===null||replaceIndex<0||replaceIndex>=images.length)return;
    if(file.size>maxSourceBytes){showError('替换图片不能超过 100 MB。');replaceIndex=null;return;}
    const item={id:++imageSeq,name:file.name||'替换图片',file:file,dataUrl:'',status:'loading',error:'',loadToken:0};
    releaseItem(images[replaceIndex]);images[replaceIndex]=item;replaceIndex=null;invalidateResult();renderThumbs();loadItem(item);
  });

  ['dragenter','dragover'].forEach(function(name){dropZone.addEventListener(name,function(event){event.preventDefault();dropZone.classList.add('dragover');});});
  ['dragleave','drop'].forEach(function(name){dropZone.addEventListener(name,function(event){event.preventDefault();dropZone.classList.remove('dragover');});});
  dropZone.addEventListener('drop',async function(event){
    event.preventDefault();event.stopPropagation();dropZone.classList.remove('dragover');if(controller)return;
    const version=listVersion;
    setStatus('正在扫描拖入的文件…');
    try{const files=await filesFromDataTransfer(event.dataTransfer);if(version!==listVersion)return;addFiles(files);setStatus(images.length?'已添加 '+images.length+' 张图片。':'未找到可添加的图片。');}
    catch(error){showError('读取拖入内容失败：'+error.message);setStatus('读取失败。');}
  });

  document.addEventListener('paste',function(event){
    if($('workspace').hidden||controller||document.querySelector('dialog[open]'))return;
    const items=Array.from(event.clipboardData&&event.clipboardData.items||[]);const files=[];
    items.forEach(function(item){if(item.kind==='file'){const f=item.getAsFile();if(f)files.push(f);}});
    if(!files.length)return;
    event.preventDefault();dropZone.classList.add('paste-hint');setTimeout(function(){dropZone.classList.remove('paste-hint');},700);addFiles(files);
  });


  depthSel.addEventListener('change',function(){updateDepthNotice();});

  $('clear').addEventListener('click',event=>{
    if(event.isTrusted&&(images.length||lastResult||controller)&&!confirm('清空本页照片、现场条件和分析结果？'))return;
    if(controller){controller.abort();generation++;controller=null;runBtn.innerHTML=runLabel;}
    images.forEach(releaseItem);lastRun=null;reports.clear();
    filesInput.value='';replaceInput.value='';images=[];dragIndex=null;replaceIndex=null;renderThumbs();
    forgetList();$('chemFocus').checked=false;$('scope').value='';['ppe','chem','fire','elec','block','waste'].forEach(function(id){$(id).selectedIndex=0;});
    lastResult=null;rawEl.textContent='';rawEl.style.display='none';
    renderEmpty();
    $('download').disabled=true;showError('');setStatus('已清空。');updateRunState();
  });

  $('toggleRaw').addEventListener('click',function(){
    rawEl.style.display=rawEl.style.display==='block'?'none':'block';
  });

  $('download').addEventListener('click',function(){
    if(!lastResult)return;
    const lines=['# 实验室安全风险分析报告',''];
    lines.push('生成时间：'+lastRun.time);
    lines.push('模型：'+lastRun.model+' · 深度：'+lastRun.depth+' · 用时：'+lastRun.duration+' 秒','');
    lines.push('识别范围：'+lastRun.coverage,'');
    lines.push('## 概览',lastResult.summary||'','');
    if(lastResult.joint)lines.push(jointLabel(lastResult),'');
    (lastResult.findings||[]).forEach(function(f){
      lines.push('## '+(f.category||'类别'));
      lines.push('- 状态：'+(f.status||''));
      lines.push('- 等级：'+(f.level==='无'&&['待人工核验','证据不足'].includes(f.status)?'尚未确定':f.level||''));
      lines.push('- 置信度：'+(f.confidence||''));
      lines.push('- 证据来源：'+(f.visibility||'')+((f.sources||[]).length?'（图 '+f.sources.map(function(s){return s.image;}).join('、')+'）':''));
      lines.push('- 识别依据：'+(f.evidence||''));
      if(f.assessment)lines.push('- '+(f.disagreement?'分歧说明':'风险研判')+'：'+f.assessment);
      lines.push('- 处置建议：'+(f.recommendation||''));
      if(f.condition_note)lines.push('- 条件核验：'+f.condition_note);
      lines.push('');
    });
    lines.push('## 后续动作',lastResult.overall||'','> '+(lastResult.disclaimer||''));
    const blob=new Blob([lines.join('\n')],{type:'text/markdown;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='实验室安全分析报告.md';a.click();
    setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
  });

  function statusClass(st){
    if(st==='风险提示')return 'risk';
    if(st==='待人工核验')return 'pending';
    if(st==='证据不足')return 'unknown';
    return 'none';
  }
  function locateFinding(f){
    const valid=(f.sources||[]).filter(function(s){return s.bbox&&s.image>=1&&s.image<=images.length;});
    if(!valid.length)return;
    const gallery=$('evidenceGallery');const card=gallery&&gallery.children[valid[0].image-1];if(!card)return;
    card.scrollIntoView({behavior:'smooth',block:'center'});card.classList.add('active');
    const target=card.querySelector('.bbox[data-category="'+f.category+'"]');
    if(target)target.classList.add('flash');
    setTimeout(function(){card.classList.remove('active');if(target)target.classList.remove('flash');},2200);
  }
  function jointLabel(data){
    const n=data.joint.conflicts;
    return modelNames(data.joint.models)+' 已联合分析六类风险'+(n?'，其中 '+n+' 项判断有分歧，请优先核实。':'。');
  }
  function render(data){
    resultEl.innerHTML='';resultEl.classList.remove('placeholder','is-loading');
    const coverage=document.createElement('p');coverage.className='panel-sub';coverage.style.marginBottom='10px';
    coverage.textContent=(data.models?.length===1?modelNames(data.models)+' · ':'')+lastRun.coverage;resultEl.appendChild(coverage);
    const summary=document.createElement('div');summary.className='summary';
    summary.textContent=data.summary||'模型未返回概览。';resultEl.appendChild(summary);

    if(data.joint){
      const note=document.createElement('div');note.className='custom-api-note';note.style.marginBottom='16px';note.style.fontSize='14px';
      note.textContent=jointLabel(data);resultEl.appendChild(note);
    }
    const gallery=document.createElement('div');gallery.className='evidence-gallery';gallery.id='evidenceGallery';
    images.forEach(function(item,idx){
      const card=document.createElement('div');card.className='evidence-card';
      const img=document.createElement('img');img.src=item.dataUrl;img.alt='现场图片 '+(idx+1);
      const label=document.createElement('span');label.className='evidence-label';label.textContent='图 '+(idx+1);
      card.appendChild(img);card.appendChild(label);gallery.appendChild(card);
    });
    resultEl.appendChild(gallery);

    const rank=f=>({'风险提示':0,'待人工核验':1,'证据不足':2,'未观察到':3}[f.status]*4+'高中低无'.indexOf(f.level));
    data.findings.slice().sort((a,b)=>rank(a)-rank(b)).forEach(function(f){
      const cls=statusClass(f.status);
      (f.sources||[]).forEach(function(src){
        const card=gallery.children[src.image-1];if(!card)return;
        const mark=document.createElement('div');mark.className='bbox '+cls;mark.dataset.category=f.category;
        mark.style.left=(src.bbox[0]*100)+'%';mark.style.top=(src.bbox[1]*100)+'%';
        mark.style.width=(src.bbox[2]*100)+'%';mark.style.height=(src.bbox[3]*100)+'%';
        mark.title=f.category+' · '+f.status;card.appendChild(mark);
      });

      const box=document.createElement('div');box.className='finding '+cls;box.id='finding-'+CATEGORIES.indexOf(f.category);
      const h=document.createElement('h4');const name=document.createElement('span');name.className='cat-name';name.textContent=f.category;h.appendChild(name);
      const badge=document.createElement('span');badge.className='badge '+cls;badge.textContent=f.status+(f.level&&f.level!=='无'?' · '+f.level:'');h.appendChild(badge);
      h.addEventListener('click',function(){locateFinding(f);});box.appendChild(h);

      const meta=document.createElement('div');meta.className='finding-meta';
      const conf=document.createElement('span');conf.className='meta-chip conf-'+({高:'high',中:'mid',低:'low'}[f.confidence]||'low');conf.textContent='置信度：'+f.confidence;meta.appendChild(conf);
      const vis=document.createElement('span');vis.className='meta-chip';vis.textContent='条件来源：'+f.visibility;meta.appendChild(vis);
      const imageIds=[];(f.sources||[]).forEach(function(s){if(imageIds.indexOf(s.image)<0)imageIds.push(s.image);});
      imageIds.forEach(function(n){const chip=document.createElement('span');chip.className='meta-chip src';chip.textContent='图 '+n;meta.appendChild(chip);});
      if(imageIds.length){const btn=document.createElement('button');btn.className='locate-btn';btn.textContent='查看参考位置';btn.addEventListener('click',function(){locateFinding(f);});meta.appendChild(btn);}
      box.appendChild(meta);

      [['识别依据',f.evidence],[f.disagreement?'分歧说明':'风险研判',f.assessment],['处置建议',f.recommendation]].forEach(function(pair){
        if(!pair[1])return;const p=document.createElement('p');const b=document.createElement('b');b.textContent=pair[0]+'：';p.appendChild(b);p.appendChild(document.createTextNode(pair[1]));box.appendChild(p);
      });
      if(f.condition_note){const p=document.createElement('div');p.className='condition-line';const b=document.createElement('b');b.textContent='条件核验：';p.appendChild(b);p.appendChild(document.createTextNode(f.condition_note));box.appendChild(p);}
      resultEl.appendChild(box);
    });
    if(data.overall){const p=document.createElement('div');p.className='summary';p.textContent='后续动作：'+data.overall;resultEl.appendChild(p);}
    if(data.disclaimer){const p=document.createElement('p');p.style.color='var(--muted)';p.style.fontSize='13px';p.textContent=data.disclaimer;resultEl.appendChild(p);}
  }

  runBtn.addEventListener('click',async function(){
    if(controller){controller.abort();return;}
    if(!images.length||!images.every(item=>item.status==='ready')||testing||verifying||(!personal&&(!verified||!picks[0].value)))return;
    let cfg=null;
    try{if(personal)cfg=personalConfig();}catch(e){showError(e.message);return;}
    const models=cfg?[]:modelList(),model=cfg?'个人 API · '+cfg.id:modelNames(models);
    if(!cfg&&(!models.length||new Set(models.map(raw)).size!==models.length)){showError('请选用不同的模型。');return;}
    const id=++generation, started=performance.now(), depth=depthSel.value;
    const conditions=vision.fields.map(key=>$(key).value);
    const review=true;
    const requested=regions(),views=vision.viewsFor(images,depth,review,requested);
    const special=chemistryTarget(),scope=[$('scope').value.trim(),special].filter(Boolean).join('。');
    if(scope.length>240){showError('专项复查需要保留关注点空间，请将手填内容缩短至 '+(239-special.length)+' 字以内。');return;}
    const signal=(controller=new AbortController()).signal;
    let phase='正在准备图片', timedOut=false;
    const seconds=()=>((performance.now()-started)/1000).toFixed(1);
    const update=()=>{if(id===generation)setStatus(phase+' · '+Math.floor((performance.now()-started)/1000)+' 秒');};
    const timer=setInterval(update,1000);
    const timeout=setTimeout(()=>{if(id===generation){timedOut=true;controller.abort();}},depth==='deep'?240000:cfg?150000:190000);
    invalidateResult();showError('');runBtn.textContent='停止分析';renderThumbs();update();
    resultEl.classList.remove('placeholder');resultEl.classList.add('is-loading');
    resultEl.textContent='正在准备 '+images.length+' 张现场图片'+(views.length>images.length?'及局部放大视图':'')+'…';
    try{
      const key=await reportKey(images,cfg?[model,cfg.url,cfg.json]:models,depth,scope,conditions).catch(()=>null);
      signal.throwIfAborted();
      for(const [k,entry] of reports)if(Date.now()-entry.at>600000)reports.delete(k);
      const previous=reports.get(key);
      if(previous){
        if(!cfg)await groupRequest('check',{},signal);
        presentReport(previous.data,previous.run);
        setStatus('已复用本页报告（'+previous.run.time+'），未再次上传。取消勾选复用即可重新识别。');
        return;
      }
      let data;
      if(cfg){
        phase='正在通过个人 API 分析六类风险';update();resultEl.textContent=phase+'…';
        data={report:await personalReport(cfg,views,depth,conditions,scope,signal)};
      }else{
        const urls=[];
        for(const v of views){
          signal.throwIfAborted();
          urls.push(await vision.prepare(v.item,v.manual?'focus':depth,v.region));
        }
        if(urls.reduce((n,url)=>n+url.length,0)>12*1024*1024-4096)
          throw Error('整图与放大区域合计过大。请降低分析深度或减少图片后重试，本次未提交。');
        signal.throwIfAborted();
        phase=model+' 正在分析六类风险';update();resultEl.textContent=phase+'…';
        data=await groupRequest('analyze',{models,urls,sizes:images.map(item=>[item.width,item.height]),regions:requested,depth,scope,conditions},signal,images.map(item=>item.original||item.file));
      }
      signal.throwIfAborted();
      if(data.report?.findings?.length!==6)throw Error('未收到完整的六类分析结果。');
      if(!cfg&&(JSON.stringify(data.report.models)!==JSON.stringify(models)||
          (models.length>1&&data.report.joint?.version!==1)||
          (models.some(m=>m==='deepseek-v4-pro'||m.startsWith('review:'))&&!data.report.findings.every(f=>f.assessment&&f.recommendation)))){
        throw Error('未收到所选模型的完整报告，请刷新页面后再试。');
      }
      lastRun={model,depth:depthSel.selectedOptions[0].textContent,time:new Date().toLocaleString('zh-CN'),duration:seconds()};
      lastRun.coverage=images.length+' 张整图'+views.filter(v=>v.region).map(v=>' · 图 '+v.image+(v.manual?' 框选区域':' '+v.label)).join('');
      if(special)lastRun.coverage+=' · 化学品专项复查'+(matched().length?'（本机建议图 '+matched().join('、')+'，需人工确认）':'');
      presentReport(data.report,lastRun);
      if(key){
        reports.set(key,{data:data.report,run:lastRun,at:Date.now()});
        if(reports.size>8)reports.delete(reports.keys().next().value);
      }
      setStatus((data.recordWarning||'')+'分析完成 · '+seconds()+' 秒'+(data.report.repaired?' · 已修复报告格式':'')+'。请现场复核。');
    }catch(err){
      if(id!==generation)return;
      renderEmpty();
      if(signal.aborted&&!timedOut){setStatus('分析已停止。');return;}
      showError(timedOut?'分析超时，请减少图片或更换模型。':err.message);
      setStatus('分析未完成 · '+seconds()+' 秒');
    }finally{
      clearTimeout(timeout);clearInterval(timer);
      if(id===generation){resultEl.classList.remove('is-loading');runBtn.innerHTML=runLabel;controller=null;renderThumbs();}
    }
  });

  function enableClip(){
    $('makeClip').disabled=images.some(x=>x.status==='loading')||!frameReady||!$('shotText').value.trim();
    $('arkCreate').disabled=$('makeClip').disabled||arkBusy||!!arkTask||!hasArk||!verified||personal;
  }
  async function syncFrame(){
    const select=$('clipImage'),selected=select.value;
    const ready=images.filter(x=>!x.demo&&x.status!=='error');
    select.replaceChildren(...ready.map(x=>new Option('图 '+(images.indexOf(x)+1)+' · '+x.name,x.id)));
    if(!ready.length)select.add(new Option('尚未选择照片',''));
    if(ready.some(x=>String(x.id)===selected))select.value=selected;
    select.disabled=ready.length<2;
    $('clipUpload').disabled=!!controller||freeSlots()<=0;
    const item=ready.find(x=>String(x.id)===select.value);
    const source=item?.status==='ready'?item.dataUrl:'';
    if(source&&source===frameSource){enableClip();return;}
    frameSource=source;frameReady=false;enableClip();
    $('shotStatus').textContent='';
    $('firstShot').download='现场首帧.jpg';
    const preview=$('clipPreview'),link=$('firstShot'),info=$('clipInfo');
    preview.hidden=link.hidden=true;
    preview.removeAttribute('src');link.removeAttribute('href');
    info.textContent=source||item?'正在准备首帧…':images.some(x=>x.demo)?'示例图不用于生成。请先移除示例图，再上传现场照片。':'请添加现场照片，或使用工作台已上传的图片。';
    if(!source)return;
    try{
      const img=new Image();img.src=source;await img.decode();
      if(source!==frameSource)return;
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,2048/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const jpeg=canvas.toDataURL('image/jpeg',0.93);
      if(!jpeg.startsWith('data:image/jpeg;base64,')||jpeg.length>8000000)throw Error();
      preview.src=link.href=jpeg;
      preview.hidden=link.hidden=false;
      info.textContent='视频首帧 · '+canvas.width+' × '+canvas.height+' · 请核对画面及敏感信息。';
      frameReady=true;enableClip();
    }catch{
      if(source===frameSource)info.textContent='首帧处理失败，请重新选择照片。';
    }
  }
  function updateShot(){
    const picker=$('shot');
    picker.querySelector('[value="report"]').disabled=!lastResult;
    if(!lastResult)picker.value='photo';
    const report=picker.value==='report';
    const facts=report?lastResult.findings.filter(f=>['风险提示','待人工核验'].includes(f.status))
      .map(f=>[f.category,f.status,f.evidence].join(' · ')).join('。'):'';
    $('shotText').value=('以首帧照片为准，保持实验室布局、设备和物品位置不变，镜头平稳缓慢推进。不要新增人物、物品或事故。'+
      (report?'只聚焦本图可见且与以下巡查记录一致的细节，忽略其他照片的内容，待核验项不作定论。'+facts:'突出现场可见的实验设施和环境细节。')).slice(0,1000);
    enableClip();
  }
  $('clipUpload').onclick=()=>{
    const version=listVersion;
    const input=document.createElement('input');
    input.type='file';input.accept=filesInput.accept;
    input.onchange=async()=>{
      const file=input.files[0];
      if(!file||version!==listVersion)return;
      const adding=addFiles([file]);
      const pending=images.find(x=>x.file===file);
      if(pending){$('clipImage').value=pending.id;syncFrame();}
      await adding;
      const item=images.find(x=>x===pending&&x.status==='ready');
      if(!item){$('shotStatus').textContent='添加失败，请检查工作台剩余空间及图片格式（浏览器可读取的图片，每张最多 100 MB）。';return;}
      $('clipImage').value=item.id;
      $('clipImage').onchange();
    };
    input.click();
  };
  $('clipImage').onchange=()=>{syncFrame();updateShot();$('shotStatus').textContent='';};
  $('shotText').oninput=enableClip;
  $('shot').onchange=updateShot;
  $('copyShot').onclick=async()=>{
    try{
      await navigator.clipboard.writeText($('shotText').value);
      $('shotStatus').textContent='提示词已复制。';
    }catch{
      $('shotText').select();
      $('shotStatus').textContent='已选中提示词，请手动复制。';
    }
  };
  const twinVideo=document.querySelector('#twin video');
  const lazyPoster=new IntersectionObserver(entries=>{
    if(!entries[0].isIntersecting)return;
    twinVideo.poster=twinVideo.dataset.preview;
    lazyPoster.disconnect();
  });
  lazyPoster.observe(twinVideo);
  for(const button of document.querySelectorAll('#twinSteps button')){
    button.onclick=()=>{
      const frame=button.dataset.frame;
      twinVideo.pause();
      twinVideo.hidden=frame!=='demo';
      $('twinFrame').hidden=frame==='demo';
      if(frame!=='demo')$('twinFrame').src='./twin/'+(frame==='restore'?'start':frame)+'.webp';
      for(const option of $('twinSteps').children)option.setAttribute('aria-pressed',String(option===button));
      $('twinWidth').textContent={
        demo:'通道净宽　1.40 米 → 0.87 米 → 1.40 米',
        start:'基准净宽 1.40 米，座椅停在通道线外。',
        risk:'座椅占用 0.53 米，净宽缩小至 0.87 米。',
        top:'俯视复核 · 按座椅最宽处计算，净宽减少约 38%。',
        restore:'座椅移回线外，净宽恢复至 1.40 米。'
      }[frame];
    };
  }
  function resetArk(){
    closeVideoConfirm();
    ++arkVersion;clearTimeout(arkTimer);arkTask=null;arkBusy=false;
    $('arkPanel').hidden=true;$('webChoice').open=true;
    $('arkCheck').hidden=true;$('arkStatus').textContent='';
    $('arkMovie').hidden=$('arkLink').hidden=true;
    $('arkMovie').removeAttribute('src');$('arkMovie').load();$('arkLink').removeAttribute('href');
  }
  function syncArk(){
    const show=!!token&&hasArk&&verified&&!personal;
    $('arkPanel').hidden=!show;$('webChoice').open=!show;
    if(!show){clearTimeout(arkTimer);$('arkMovie').pause();return;}
    if(!arkTask&&!arkBusy){
      try{arkTask=JSON.parse(sessionStorage.getItem('labVideoTask:'+currentUser+':'+teamId));}catch{}
    }
    enableClip();
    if(arkTask&&!arkBusy)pollArk();
  }
  function rememberArk(task){
    arkTask=task;
    try{
      if(task)sessionStorage.setItem('labVideoTask:'+currentUser+':'+teamId,JSON.stringify(task));
      else sessionStorage.removeItem('labVideoTask:'+currentUser+':'+teamId);
    }catch{}
  }
  async function pollArk(){
    if(!arkTask||arkBusy||$('arkPanel').hidden)return;
    clearTimeout(arkTimer);
    const version=arkVersion,task=arkTask;
    arkBusy=true;$('arkCheck').disabled=true;enableClip();
    try{
      const result=await request('video-status',task);
      if(version!==arkVersion)return;
      if(result.status==='queued'||result.status==='running'){
        $('arkStatus').textContent=(result.status==='queued'?'正在排队':'正在生成')+' · '+task.id+' · 自动更新进度';
        if(!$('arkPanel').hidden)arkTimer=setTimeout(pollArk,12000);
      }else{
        if(result.status==='succeeded'&&result.url?.startsWith('https://')){
          $('arkMovie').src=$('arkLink').href=result.url;
          $('arkMovie').hidden=$('arkLink').hidden=false;
          $('arkStatus').textContent='视频已生成，请及时保存。方舟提供的链接有时效。';
        }else{
          $('arkStatus').textContent='任务未完成（'+result.status+'），请在方舟控制台核对任务 '+task.id+'。';
        }
        rememberArk(null);
      }
    }catch(e){
      if(version===arkVersion){
        $('arkStatus').textContent=e.message+' 任务 '+task.id;
        if(/任务凭据无效|任务不存在或已过期/.test(e.message))rememberArk(null);
      }
    }finally{
      if(version===arkVersion){
        arkBusy=false;$('arkCheck').disabled=false;$('arkCheck').hidden=!arkTask;enableClip();
      }
    }
  }
  $('arkCheck').onclick=pollArk;
  const videoConfirm=$('videoConfirm');
  let videoDraft=null;
  function closeVideoConfirm(){
    videoDraft=null;
    if(videoConfirm.open)videoConfirm.close();
    $('videoStill').removeAttribute('src');
    $('videoPrompt').textContent='';
    $('videoCost').textContent='';
  }
  videoConfirm.oncancel=closeVideoConfirm;
  $('videoCancel').onclick=closeVideoConfirm;
  $('videoDream').href=$('dreamWeb').href;
  function showVideoProgress(message){
    const status=$('arkStatus');
    status.textContent=message;
    status.focus({preventScroll:true});
    status.scrollIntoView({block:'center'});
  }
  $('arkCreate').onclick=()=>{
    enableClip();
    if($('arkCreate').disabled||videoConfirm.open)return;
    const selected=images.find(item=>item.dataUrl===frameSource&&item.status==='ready');
    if(!selected)return showVideoProgress('请重新选择一张现场照片。');
    const data={image:$('clipPreview').src,prompt:$('shotText').value.trim()};
    videoDraft={selected,data,source:frameSource,team:teamId,version:arkVersion};
    $('videoStill').src=data.image;
    $('videoPrompt').textContent=data.prompt;
    $('videoCost').textContent='确认后将首帧和提示词发给火山方舟，按本组 API 计费。原图和视频任务对「'+teamName+'」全组可见，提交后即使生成失败也可能扣次。';
    videoConfirm.showModal();
    videoConfirm.scrollTop=0;
  };
  $('videoSubmit').onclick=async()=>{
    if(!videoConfirm.open||!videoDraft||arkBusy||arkTask)return;
    const {selected,data,source,team,version:draftVersion}=videoDraft;
    closeVideoConfirm();
    enableClip();
    if($('arkCreate').disabled||team!==teamId||draftVersion!==arkVersion||
       !images.includes(selected)||source!==frameSource||selected.dataUrl!==source||
       data.prompt!==$('shotText').value.trim()||data.image!==$('clipPreview').src){
      showVideoProgress('照片、提示词或小组已变化，请重新确认生成。');
      return;
    }
    const original=selected.original||selected.file;
    resetArk();$('arkPanel').hidden=false;$('webChoice').open=false;
    const version=arkVersion;
    arkBusy=true;enableClip();showVideoProgress('正在提交给火山方舟，请勿重复操作。');
    try{
      const result=await groupRequest('video',data,AbortSignal.timeout(120000),[original]);
      if(version!==arkVersion)return;
      if(!result.id||!result.proof)throw Error('未收到任务编号。');
      rememberArk({id:result.id,proof:result.proof});
      $('arkStatus').textContent='已提交 · '+result.id;
      $('arkCheck').hidden=false;$('arkCheck').disabled=false;
    }catch(e){
      if(version===arkVersion){
        const uncertain=e.name==='TimeoutError'||e.message.includes('无法连接组内服务');
        showVideoProgress(uncertain?'提交连接中断，请先在方舟控制台核对任务记录，避免重复计费。':e.message);
      }
    }finally{
      if(version===arkVersion){arkBusy=false;enableClip();if(arkTask)pollArk();}
    }
  };
  $('makeClip').onclick=async()=>{
    if(!frameReady||$('makeClip').disabled)return;
    const source=frameSource;
    const prompt=$('shotText').value.trim();
    const file=$('firstShot');
    const name='现场首帧-'+Date.now()+'.jpg';
    file.download=name;
    file.click();
    let copying;
    try{copying=navigator.clipboard?.writeText(prompt);}catch{}
    $('dreamWeb').click();
    let copied=false;
    if(copying){
      try{await copying;copied=true;}catch{}
    }
    if(source!==frameSource)return;
    $('shotStatus').textContent='请在下载记录中查找 '+name+'。'+
      (copied?'提示词已复制。':'浏览器未允许自动复制，请手动复制提示词。')+
      '若没有打开新页面，请点「直接打开即梦视频页」。';
  };
  updateShot();syncFrame();
  const steps=[...document.querySelectorAll('.steps a')];
  const navLinks=[...document.querySelectorAll('.top-nav a')];
  function markCurrent(links,hash){
    for(const link of links){
      if(link.hash===hash)link.setAttribute('aria-current','location');
      else link.removeAttribute('aria-current');
    }
  }
  function activeSection(hash){
    const section=['#results','#twin'].includes(hash)?hash:'#analysis';
    markCurrent(navLinks,section);
    markCurrent(steps,hash==='#analysis'?'#input':hash);
  }
  for(const link of [...steps,...navLinks]){
    link.addEventListener('click',()=>{
      if(link.hash==='#analyze')$('analyze').open=true;
      activeSection(link.hash);
    });
  }
  $('input').addEventListener('focusin',e=>{
    activeSection(e.target.closest('.conditions')?'#conditions':e.target.closest('.setup,.actions')?'#analyze':'#input');
  });
  $('results').addEventListener('focusin',()=>activeSection('#results'));
  $('twin').addEventListener('focusin',()=>activeSection('#twin'));
  activeSection('#input');
  $('analyze').addEventListener('change',updateSummary);
  window.addEventListener('beforeunload',e=>{
    if(controller||arkBusy){e.preventDefault();e.returnValue=true;}
  });
  window.addEventListener('offline',()=>setStatus('网络已断开，请检查网络连接。'));
  window.addEventListener('online',()=>setStatus('网络已恢复。'));
  updateDepthNotice();updateRunState();
  if(resumeGuest)$('guest').click();
  deviceStore('get').then(record=>{
    if(!record||token||savedDevice)return;
    if(record.expires<=Date.now())return clearSaved();
    savedDevice=record;showSaved();
  }).catch(()=>{});
})();
