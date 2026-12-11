(function () {
  const $ = (id) => document.getElementById(id);
  const statusEl=$('status'), errorEl=$('error'), resultEl=$('result'), rawEl=$('raw');
  const runBtn=$('run'), filesInput=$('files'), replaceInput=$('replaceFiles'), modelSel=$('model'), depthSel=$('depth');
  const dropZone=$('drop'), dropText=$('dropText'), thumbsEl=$('thumbs');
  let images=[], controller=null, lastResult=null;
  let imageSeq=0, dragIndex=null, replaceIndex=null;
  const CUSTOM_STORAGE_KEY='lab_safety_step5_session_v1';
  const BUILTIN_CUSTOM_MODELS = [];
  let userCustomModels = loadUserCustomModels();
  const CUSTOM_PREFIX = 'custom:';
  function getCustomModels(){return BUILTIN_CUSTOM_MODELS.concat(userCustomModels);}
  function findCustom(value){return value && value.indexOf(CUSTOM_PREFIX)===0 ? getCustomModels().find(function(m){return m.id===value.slice(CUSTOM_PREFIX.length);}) : null;}
  function isStep5(model){return model?.modelId?.trim().toLowerCase()==='step-5';}

  function loadUserCustomModels(){
    try{
      const raw=JSON.parse(sessionStorage.getItem(CUSTOM_STORAGE_KEY)||'[]');
      if(!Array.isArray(raw))return [];
      return raw.filter(function(m){return m&&typeof m==='object'&&m.id&&m.modelId&&m.endpoint;}).map(function(m){
        return {id:String(m.id),name:String(m.name||m.modelId),endpoint:String(m.endpoint),modelId:String(m.modelId),
          apiKey:String(m.apiKey||''),maxTokens:Number(m.maxTokens)||4500,temperature:Number.isFinite(Number(m.temperature))?Number(m.temperature):0.3,
          jsonMode:m.jsonMode!==false};
      });
    }catch(e){return [];}
  }
  function saveUserCustomModels(){
    try{sessionStorage.setItem(CUSTOM_STORAGE_KEY,JSON.stringify(userCustomModels));return true;}
    catch(e){showError('无法保存到浏览器本地存储，请检查浏览器隐私设置。');return false;}
  }
  function normalizeCustomEndpoint(value){
    let endpoint=String(value||'').trim().replace(/\/+$/,'');
    if(/\/v1$/i.test(endpoint))endpoint+='/chat/completions';
    return endpoint;
  }
  function customModelFromForm(existing){
    const endpoint=normalizeCustomEndpoint($('customEndpoint').value);
    const modelId=$('customModelName').value.trim();
    const name=$('customName').value.trim()||modelId;
    const apiKey=$('customApiKey').value.trim()||(existing&&endpoint===existing.endpoint&&existing.apiKey)||'';
    let url;
    try{url=new URL(endpoint);}catch(e){throw new Error('API Endpoint 不是合法 URL。');}
    if(url.protocol!=='https:'||url.username||url.password)throw new Error('请使用不含账号密码的 HTTPS 接口地址。');
    if(!modelId)throw new Error('请填写模型 ID。');
    if(!apiKey)throw new Error('请填写 API Key。');
    const maxTokens=Math.max(256,Math.min(32000,parseInt($('customMaxTokens').value,10)||4500));
    const temperature=Math.max(0,Math.min(2,Number($('customTemperature').value)||0));
    return {id:existing?existing.id:('user_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7)),
      name:name,endpoint:endpoint,modelId:modelId,apiKey:apiKey,maxTokens:maxTokens,temperature:temperature,
      jsonMode:$('customJsonMode').checked};
  }
  function updateCustomApiSummary(){
    const count=userCustomModels.length;
    $('customApiSummary').textContent=count?('已保存 '+count+' 个自定义 API · Key 仅存当前标签页'):'首次使用请配置 Step-5 密钥';
  }
  function refreshModelSelect(){
    const previous=modelSel.value;
    modelSel.innerHTML='';
    const customs=getCustomModels();
    if(customs.length){
      const group=document.createElement('optgroup');group.label='自定义模型（浏览器直连）';
      customs.forEach(function(m){const o=document.createElement('option');o.value=CUSTOM_PREFIX+m.id;o.textContent=m.name||m.modelId;group.appendChild(o);});
      modelSel.appendChild(group);
    }
    if(!customs.length){const o=document.createElement('option');o.value='';o.textContent='请先配置 Step-5 或其他接口';modelSel.appendChild(o);}
    const values=Array.from(modelSel.options).map(function(o){return o.value;});
    if(previous&&values.indexOf(previous)>=0)modelSel.value=previous;
    else if(customs.length)modelSel.value=CUSTOM_PREFIX+customs[0].id;
    updateCustomApiSummary();updateRunState();updateDepthNotice();
  }
  function renderCustomModelList(){
    const list=$('customModelList');list.innerHTML='';
    if(!userCustomModels.length){
      const empty=document.createElement('div');empty.className='custom-model-empty';empty.textContent='尚未保存自定义 API。填写下方表单即可添加。';list.appendChild(empty);return;
    }
    userCustomModels.forEach(function(model){
      const item=document.createElement('div');item.className='custom-model-item';
      const info=document.createElement('div');info.className='custom-model-info';
      const name=document.createElement('strong');name.textContent=model.name;info.appendChild(name);
      const meta=document.createElement('span');meta.textContent=model.modelId+' · '+model.endpoint;info.appendChild(meta);item.appendChild(info);
      const actions=document.createElement('div');actions.className='custom-model-actions';
      const edit=document.createElement('button');edit.type='button';edit.textContent='编辑';
      edit.addEventListener('click',function(){
        $('customEditId').value=model.id;$('customName').value=model.name;$('customModelName').value=model.modelId;
        $('customEndpoint').value=model.endpoint;$('customApiKey').value='';$('customApiKey').placeholder='编辑时留空则保留原 Key';
        $('customMaxTokens').value=model.maxTokens;$('customTemperature').value=model.temperature;$('customJsonMode').checked=model.jsonMode!==false;
        $('customApiPanel').hidden=false;$('manageCustomApi').textContent='收起自定义 API';$('customModelForm').scrollIntoView({behavior:'smooth',block:'center'});
      });actions.appendChild(edit);
      const del=document.createElement('button');del.type='button';del.textContent='删除';del.className='danger';
      del.addEventListener('click',function(){
        if(!confirm('确定删除“'+model.name+'”吗？该操作只会删除当前标签页保存的配置。'))return;
        userCustomModels=userCustomModels.filter(function(m){return m.id!==model.id;});saveUserCustomModels();renderCustomModelList();refreshModelSelect();reports.clear();resetReport();
        if($('customEditId').value===model.id)resetCustomForm();
      });actions.appendChild(del);item.appendChild(actions);list.appendChild(item);
    });
  }
  function resetCustomForm(){
    $('customModelForm').reset();$('customEditId').value='';$('customApiKey').placeholder='输入接口 Key；编辑时留空则保留原 Key';
    $('customTestResult').className='custom-test-result';$('customTestResult').textContent='';
  }
  function setCustomTestResult(text,ok){
    const box=$('customTestResult');box.textContent=text;box.className='custom-test-result show '+(ok?'ok':'err');
  }
  async function testCustomApi(){
    const button=$('testCustomApi');
    try{
      const model=customModelFromForm(userCustomModels.find(function(m){return m.id===$('customEditId').value;}));
      button.disabled=true;button.textContent='正在测试…';setCustomTestResult('正在向接口发送最小请求…',true);
      const response=await fetch(model.endpoint,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','Authorization':'Bearer '+model.apiKey},
        body:JSON.stringify({model:model.modelId,messages:[{role:'user',content:'只回复 OK'}],max_tokens:32,stream:false})});
      const text=await response.text();
      if(!response.ok)throw new Error('HTTP '+response.status+'：'+text.slice(0,240));
      let data;try{data=JSON.parse(text);}catch(e){throw new Error('接口返回的不是合法 JSON。');}
      const content=data.choices&&data.choices[0]&&data.choices[0].message&&data.choices[0].message.content;
      setCustomTestResult('连接成功'+(content?'，模型回复：'+String(content).slice(0,120):'。'),true);
    }catch(error){setCustomTestResult('连接失败：'+error.message,false);}
    finally{button.disabled=false;button.textContent='测试连接';}
  }
  function initCustomApiUi(){
    $('stepPreset').addEventListener('click',()=>{
      resetCustomForm();
      $('customName').value='Step 5 · 自定义';
      $('customModelName').value='step-5';
      $('customEndpoint').value='https://co.air-outer.com/v1/chat/completions';
      $('customTemperature').value='0.1';$('customMaxTokens').value='8192';
      $('customApiKey').focus();
    });
    $('manageCustomApi').addEventListener('click',function(){
      const panel=$('customApiPanel');panel.hidden=!panel.hidden;
      $('manageCustomApi').lastChild.textContent=panel.hidden?'管理自定义 API':'收起自定义 API';
    });
    $('cancelCustomApi').addEventListener('click',function(){$('customApiPanel').hidden=true;$('manageCustomApi').lastChild.textContent='管理自定义 API';});
    $('testCustomApi').addEventListener('click',testCustomApi);
    $('customModelForm').addEventListener('submit',function(event){
      event.preventDefault();
      try{
        const existing=userCustomModels.find(function(m){return m.id===$('customEditId').value;});
        const model=customModelFromForm(existing);
        if(existing)userCustomModels=userCustomModels.map(function(m){return m.id===existing.id?model:m;});
        else userCustomModels.push(model);
        if(!saveUserCustomModels())return;
        resetCustomForm();renderCustomModelList();refreshModelSelect();modelSel.value=CUSTOM_PREFIX+model.id;reports.clear();resetReport();updateRunState();
        $('customApiPanel').hidden=true;$('manageCustomApi').lastChild.textContent='管理自定义 API';
        updateDepthNotice();
        setStatus('已保存并切换到自定义模型：'+model.name);
      }catch(error){showError(error.message);}
    });
    renderCustomModelList();refreshModelSelect();
  }

  const vision=window.LabVision;
  const DEPTH_NOTICE = {
    fast:'快速档保留整图，长边最多 1280 像素。查看小字、线缆或容器细节时建议用深度档。',
    std:'标准档保留更多细节，长边最多 1792 像素，适合多图联合检查。',
    deep:'深度档长边最多 2400 像素。单图宽高达到 900 × 600 时，另取中部横带复核台面细节，耗时可能增加。'
  };
  const CATEGORIES=vision.categories;
  const controls=[modelSel,depthSel,$('scope'),...vision.fields.map($)];
  let generation=0, lastRun=null;
  const reports=new Map();
  async function reportKey(items,model,depth,scope,conditions){
    if(!$('reuse').checked||!globalThis.crypto?.subtle)return null;
    const hashes=await Promise.all(items.map(async item=>{
      if(!item.digest)item.digest=item.file.arrayBuffer().then(buffer=>crypto.subtle.digest('SHA-256',buffer))
        .then(digest=>Array.from(new Uint8Array(digest)).join('.'));
      return item.digest;
    }));
    return JSON.stringify([hashes,model,depth,scope,conditions]);
  }
  function presentReport(data,run){
    lastResult=data;lastRun=run;render(data);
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
    resultEl.classList.remove('is-loading');
    resultEl.classList.add('placeholder');
    resultEl.innerHTML='<div class="empty-state"><div class="empty-visual"><span class="ring"></span><span class="ring"></span><span class="ring"></span><span class="core"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.4c0 4.5 3.2 7.7 7.5 9.6 4.3-1.9 7.5-5.1 7.5-9.6V6L12 3Z"/><path d="m9 12 2 2 4-4"/></svg></span></div><h3>等待分析素材</h3><p>上传现场图片并开始分析后，六类风险的判断依据与处置建议会显示在这里。</p></div>';
  }
  function updateRunState(){
    const ready=images.length>0 && images.every(function(item){return item.status==='ready';});
    runBtn.disabled=controller?false:!(ready && modelSel.value);
    filesInput.disabled=!!controller;replaceInput.disabled=!!controller;$('reuse').disabled=!!controller;
    for(const el of controls) el.disabled=!!controller;
    document.querySelectorAll('#customApiPanel button,#manageCustomApi').forEach(el=>{el.disabled=!!controller;});
    dropZone.classList.toggle('is-busy',!!controller);dropZone.setAttribute('aria-disabled',controller?'true':'false');
  }

  function updateDepthNotice(){
    const notice=$('depthNotice');
    if(isStep5(findCustom(modelSel.value))){
      notice.classList.remove('warn');
      notice.querySelector('span').textContent='Step-5 细节复核 · 上传 1–2 张且单图达到 900 × 600 时，保留整图并附加局部图。发现堆物但占用情况不明时，会向同一接口再发送整图复核一次，可能增加用量。';
      return;
    }
    notice.classList.toggle('warn',depthSel.value==='fast');
    notice.querySelector('span').textContent=DEPTH_NOTICE[depthSel.value]||'';
  }

  function errorText(err){
    const code=String(err?.error?.code||err?.code||'');
    if(code==='gateway_stream_interrupted')return '模型输出中断，请重试或更换图片模型。';
    if(code==='gateway_network_error')return '网络连接中断，请检查网络后重试。';
    if(code==='capability_disabled')return '云端模型尚未开启，请联系应用所有者。';
    if(code==='login_required')return '当前访问需要登录，请登录后再分析。';
    if(code==='model_not_granted')return '所选模型未开通，请换一个模型。';
    if(code.indexOf('quota_')===0)return '模型额度或频率受限，请稍后再试。';
    if(code.indexOf('gateway_')===0||code.indexOf('model_')===0)return '模型服务暂时不可用，请重试。';
    if(code.indexOf('auth_')===0)return '云端访问校验未通过，请刷新页面重试。';
    return (err&&err.message)?err.message:'分析失败，请重试。';
  }

  async function init(){
    const saved=getCustomModels().filter(isStep5);
    if(saved.length===1)modelSel.value=CUSTOM_PREFIX+saved[0].id;
    if(!getCustomModels().length){
      $('customName').value='Step 5 · 自定义';
      $('customModelName').value='step-5';
      $('customEndpoint').value='https://co.air-outer.com/v1/chat/completions';
      $('customTemperature').value='0.1';
      $('customMaxTokens').value='8192';
      $('customApiPanel').hidden=false;
      $('manageCustomApi').lastChild.textContent='收起自定义 API';
      setStatus('请先填写 API Key 并保存，再上传图片开始分析。');
    }else setStatus('自定义接口已就绪，请上传现场图片。');
    updateDepthNotice();updateRunState();
  }

  function updateDropText(){
    if(!images.length){dropText.textContent='点击选择、拖入图片 / 文件夹，或 Ctrl+V 粘贴';return;}
    const ready=images.filter(function(item){return item.status==='ready';}).length;
    dropText.textContent='已添加 '+images.length+' 张图片'+(ready<images.length?'（'+ready+' 张可分析）':'');
  }

  function invalidateResult(){
    lastResult=null;lastRun=null;rawEl.textContent='';rawEl.style.display='none';$('download').disabled=true;renderEmpty();
  }

  function renderThumbs(){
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
    updateDropText();updateRunState();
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
  async function loadItem(item){
    if(!item||!item.file||controller)return;
    releaseItem(item);
    const token=item.loadToken;
    item.status='loading';item.error='';
    item.dataUrl=URL.createObjectURL(item.file);
    const img=new Image();img.src=item.dataUrl;
    try{
      await img.decode();
      if(token!==item.loadToken)return;
      item.width=img.naturalWidth;item.height=img.naturalHeight;
      if(!item.width||!item.height)throw new Error('图片尺寸异常');
      item.status='ready';
      // Encode while the user fills in the conditions. Only the selected size is retained.
      vision.prepare(item,depthSel.value,null).catch(()=>{});
    }catch(e){
      if(token!==item.loadToken)return;
      releaseItem(item);item.status='error';item.error='图片解码失败，请更换图片';
    }
    renderThumbs();
  }

  function addFiles(fileList){
    if(controller)return;
    showError('');const files=Array.from(fileList||[]).filter(function(f){return f&&f.size>=0;});
    if(!files.length){showError('没有找到可添加的图片文件。');return;}
    const slots=4-images.length;
    if(slots<=0){showError('最多 4 张图片，请先删除或替换现有图片。');return;}
    const accepted=[];let skipped=0,tooLarge=0;
    for(const f of files){
      if(!/^image\/(jpeg|png|webp)$/.test(f.type)){skipped++;continue;}
      if(f.size>20*1024*1024){tooLarge++;continue;}
      if(accepted.length>=slots)break;
      accepted.push(f);
    }
    const notes=[];
    if(skipped)notes.push('已忽略 '+skipped+' 个非图片文件');
    if(tooLarge)notes.push('已忽略 '+tooLarge+' 个超过 20 MB 的文件');
    if(files.length>slots&&accepted.length===slots)notes.push('最多保留 4 张，超出部分未添加');
    if(notes.length)showError(notes.join('；')+'。');
    if(!accepted.length){updateRunState();return;}
    const newItems=accepted.map(function(file){return {id:++imageSeq,name:file.name||'粘贴图片',file:file,dataUrl:'',status:'loading',error:'',loadToken:0};});
    invalidateResult();images.push.apply(images,newItems);renderThumbs();newItems.forEach(loadItem);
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
    if(!/^image\/(jpeg|png|webp)$/.test(file.type)){showError('替换文件仅支持 JPG、PNG 或 WebP。');replaceIndex=null;return;}
    if(file.size>20*1024*1024){showError('替换图片不能超过 20 MB。');replaceIndex=null;return;}
    const item={id:++imageSeq,name:file.name||'替换图片',file:file,dataUrl:'',status:'loading',error:'',loadToken:0};
    releaseItem(images[replaceIndex]);images[replaceIndex]=item;replaceIndex=null;invalidateResult();renderThumbs();loadItem(item);
  });

  ['dragenter','dragover'].forEach(function(name){dropZone.addEventListener(name,function(event){event.preventDefault();dropZone.classList.add('dragover');});});
  ['dragleave','drop'].forEach(function(name){dropZone.addEventListener(name,function(event){event.preventDefault();dropZone.classList.remove('dragover');});});
  dropZone.addEventListener('drop',async function(event){
    event.preventDefault();event.stopPropagation();dropZone.classList.remove('dragover');if(controller)return;
    setStatus('正在扫描拖入的文件…');
    try{const files=await filesFromDataTransfer(event.dataTransfer);addFiles(files);setStatus(images.length?'已添加 '+images.length+' 张图片。':'未找到可添加的图片。');}
    catch(error){showError('读取拖入内容失败：'+error.message);setStatus('读取失败。');}
  });

  document.addEventListener('paste',function(event){
    if(controller)return;
    const items=Array.from(event.clipboardData&&event.clipboardData.items||[]);const files=[];
    items.forEach(function(item){if(item.kind==='file'&&/^image\/(jpeg|png|webp)$/.test(item.type)){const f=item.getAsFile();if(f)files.push(f);}});
    if(!files.length)return;
    event.preventDefault();dropZone.classList.add('paste-hint');setTimeout(function(){dropZone.classList.remove('paste-hint');},700);addFiles(files);
  });

  modelSel.addEventListener('change',function(){updateDepthNotice();updateRunState();});
  depthSel.addEventListener('change',function(){updateDepthNotice();});

  $('clear').addEventListener('click',function(){
    if(controller){controller.abort();generation++;controller=null;runBtn.innerHTML=runLabel;}
    images.forEach(releaseItem);lastRun=null;reports.clear();
    filesInput.value='';replaceInput.value='';images=[];dragIndex=null;replaceIndex=null;renderThumbs();
    $('scope').value='';['ppe','chem','fire','elec','block','waste'].forEach(function(id){$(id).selectedIndex=0;});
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
    lines.push('## 概览',lastResult.summary||'','');
    (lastResult.findings||[]).forEach(function(f){
      lines.push('## '+(f.category||'类别'));
      lines.push('- 状态：'+(f.status||''));
      lines.push('- 等级：'+(f.level||''));
      lines.push('- 置信度：'+(f.confidence||''));
      lines.push('- 证据来源：'+(f.visibility||'')+((f.sources||[]).length?'（图 '+f.sources.map(function(s){return s.image;}).join('、')+'）':''));
      lines.push('- 画面依据：'+(f.evidence||''));
      lines.push('- 处置建议：'+(f.recommendation||''));
      if(f.condition_note)lines.push('- 条件核验：'+f.condition_note);
      lines.push('');
    });
    lines.push('## 后续动作',lastResult.overall||'','> '+(lastResult.disclaimer||''));
    const blob=new Blob([lines.join('\n')],{type:'text/markdown;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='实验室安全分析报告.md';a.click();
    setTimeout(function(){URL.revokeObjectURL(a.href);},1000);
  });

  // 自定义模型：浏览器直连 OpenAI 兼容接口，按 SSE 流式读取增量内容。
  async function callCustom(model, messages, signal, onDelta){
    if(!model.endpoint||!model.apiKey)throw new Error('自定义模型配置不完整。');
    const payload={model:model.modelId||model.id,messages:messages,stream:true,
      temperature:Number.isFinite(Number(model.temperature))?Number(model.temperature):0.3,
      max_tokens:Number(model.maxTokens)||4500};
    if(isStep5(model))payload.reasoning_effort='low';
    if(model.jsonMode!==false)payload.response_format={type:'json_object'};
    const response=await fetch(model.endpoint,{method:'POST',redirect:'error',signal:signal,
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+model.apiKey},
      body:JSON.stringify(payload)});
    if(!response.ok){let detail='';try{detail=(await response.text()).slice(0,240);}catch(e){}
      const e=new Error('自定义模型接口返回 '+response.status+'：'+detail);e.code='custom_http_'+response.status;throw e;}
    const contentType=response.headers.get('content-type')||'';
    if(contentType.indexOf('text/event-stream')<0){
      const text=await response.text();let parsed;try{parsed=JSON.parse(text);}catch(e){throw new Error('自定义模型返回的不是合法 JSON。');}
      if(parsed.error)throw new Error(parsed.error.message||'自定义模型返回错误。');
      if(parsed.choices?.[0]?.finish_reason==='length')throw new Error('自定义模型输出被截断，请提高最大输出长度或减少图片数量。');
      const content=parsed.choices&&parsed.choices[0]&&parsed.choices[0].message&&parsed.choices[0].message.content;
      if(content)onDelta(String(content));return;
    }
    const reader=response.body.getReader(), decoder=new TextDecoder();let buffer='';
    while(true){
      const chunk=await reader.read();
      buffer+=chunk.done?decoder.decode()+'\n':decoder.decode(chunk.value,{stream:true});
      const lines=buffer.split('\n');buffer=lines.pop()||'';
      for(const line of lines){
        const t=line.trim();if(!t||t.indexOf('data:')!==0)continue;
        const data=t.slice(5).trim();if(data==='[DONE]'){await reader.cancel().catch(()=>{});return;}if(!data)continue;
        let parsed;try{parsed=JSON.parse(data);}catch(e){continue;}
        if(parsed.choices?.[0]?.finish_reason==='length')throw new Error('自定义模型输出被截断，请提高最大输出长度或减少图片数量。');
        const delta=parsed.choices&&parsed.choices[0]&&parsed.choices[0].delta;
        if(delta&&delta.content){onDelta(delta.content);}
        else if(parsed.error){throw new Error(parsed.error.message||'自定义模型返回错误。');}
      }
      if(chunk.done)break;
    }
  }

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
  function render(data){
    resultEl.innerHTML='';resultEl.classList.remove('placeholder','is-loading');
    const summary=document.createElement('div');summary.className='summary';
    summary.textContent=data.summary||'模型未返回概览。';resultEl.appendChild(summary);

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
      const badge=document.createElement('span');badge.className='badge '+cls;badge.textContent=f.status+' · '+f.level;h.appendChild(badge);
      h.addEventListener('click',function(){locateFinding(f);});box.appendChild(h);

      const meta=document.createElement('div');meta.className='finding-meta';
      const conf=document.createElement('span');conf.className='meta-chip conf-'+({高:'high',中:'mid',低:'low'}[f.confidence]||'low');conf.textContent='置信度：'+f.confidence;meta.appendChild(conf);
      const vis=document.createElement('span');vis.className='meta-chip';vis.textContent='条件来源：'+f.visibility;meta.appendChild(vis);
      const imageIds=[];(f.sources||[]).forEach(function(s){if(imageIds.indexOf(s.image)<0)imageIds.push(s.image);});
      imageIds.forEach(function(n){const chip=document.createElement('span');chip.className='meta-chip src';chip.textContent='图 '+n;meta.appendChild(chip);});
      if(imageIds.length){const btn=document.createElement('button');btn.className='locate-btn';btn.textContent='查看参考位置';btn.addEventListener('click',function(){locateFinding(f);});meta.appendChild(btn);}
      box.appendChild(meta);

      [['画面依据',f.evidence],['处置建议',f.recommendation]].forEach(function(pair){
        if(!pair[1])return;const p=document.createElement('p');const b=document.createElement('b');b.textContent=pair[0]+'：';p.appendChild(b);p.appendChild(document.createTextNode(pair[1]));box.appendChild(p);
      });
      if(f.condition_note){const p=document.createElement('div');p.className='condition-line';const b=document.createElement('b');b.textContent='条件核验：';p.appendChild(b);p.appendChild(document.createTextNode(f.condition_note));box.appendChild(p);}
      resultEl.appendChild(box);
    });
    if(data.overall){const p=document.createElement('div');p.className='summary';p.textContent='后续动作：'+data.overall;resultEl.appendChild(p);}
    if(data.disclaimer){const p=document.createElement('p');p.style.color='var(--muted)';p.style.fontSize='13px';p.textContent=data.disclaimer;resultEl.appendChild(p);}
  }

  async function requestAnswer(messages,custom,model,depth,signal,onDelta){
    if(!custom)throw new Error('请先配置自定义模型。');
    await callCustom(custom,messages,signal,onDelta);
  }

  runBtn.addEventListener('click',async function(){
    if(controller){controller.abort();return;}
    if(!images.length||!images.every(item=>item.status==='ready')||!modelSel.value)return;
    const id=++generation, started=performance.now(), model=modelSel.value, depth=depthSel.value;
    const custom=findCustom(model), conditions=vision.fields.map(key=>$(key).value);
    const review=isStep5(custom);
    const views=vision.viewsFor(images,depth,review), scope=$('scope').value.trim();
    const signal=(controller=new AbortController()).signal;
    let answer='', phase='正在准备图片', timedOut=false;
    const seconds=()=>((performance.now()-started)/1000).toFixed(1);
    const update=()=>{if(id===generation)setStatus(phase+' · '+Math.floor((performance.now()-started)/1000)+' 秒');};
    const timer=setInterval(update,1000);
    const timeout=setTimeout(()=>{if(id===generation){timedOut=true;controller.abort();}},depth==='deep'?240000:150000);
    invalidateResult();showError('');runBtn.textContent='停止分析';renderThumbs();update();
    resultEl.classList.remove('placeholder');resultEl.classList.add('is-loading');
    resultEl.textContent='正在准备 '+images.length+' 张现场图片'+(views.length>images.length?'及台面局部视图':'')+'…';
    try{
      const key=await reportKey(images,model,depth,scope,conditions).catch(()=>null);
      signal.throwIfAborted();
      for(const [k,entry] of reports)if(Date.now()-entry.at>600000)reports.delete(k);
      const previous=reports.get(key);
      if(previous){
        presentReport(previous.data,previous.run);
        setStatus('已复用本页报告（'+previous.run.time+'），未再次上传。取消勾选复用即可重新识别。');
        return;
      }
      const messages=await vision.messages(views,depth,conditions,scope,review);
      const originals=messages[1].content.slice(1,images.length+1);
      signal.throwIfAborted();
      for(let attempt=0;attempt<2;attempt++){
        phase=attempt?'正在修正报告格式':'正在检查六类风险';update();
        resultEl.textContent=phase+'，请稍候…';
        answer='';
        await requestAnswer(messages,custom,model,depth,signal,delta=>{
          if(signal.aborted)return;
          if(!answer){phase='正在整理证据与建议';resultEl.textContent=phase+'…';update();}
          answer+=delta;
        });
        signal.throwIfAborted();
        if(!answer.trim())throw new Error('模型未返回报告，请更换图片模型或提高输出上限。');
        try{lastResult=vision.parse(answer,views,conditions);}
        catch(e){
          if(attempt)throw new Error('模型报告校验失败：'+e.message);
          // A format-only correction needs no second upload of the photographs.
          messages[1].content=messages[1].content.slice(0,1);
          messages.push({role:'assistant',content:answer.slice(0,12000)},
            {role:'user',content:(review?'整合成唯一一份报告，每类只留最严重的可见隐患，合计恰好6行。':'')+'只修正刚才的 JSON 格式。'+e.message+'。不补造事实；若缺少某类信息，明确标为证据不足并给出补拍建议。'});
          continue;
        }
        let accessStatus='',accessFailed=false;
        if(review&&vision.needsAccessCheck(lastResult,conditions)){
          phase='正在复核堆物与取用空间';update();resultEl.textContent=phase+'…';
          let reply='';
          try{
            const checkSignal=AbortSignal.any([signal,AbortSignal.timeout(35000)]);
            await requestAnswer(vision.accessMessages(originals),custom,model,depth,checkSignal,delta=>{reply+=delta;});
            signal.throwIfAborted();
            lastResult=vision.applyAccessCheck(lastResult,reply,views);
            accessStatus=' · 已复核堆物位置';
          }catch(e){
            signal.throwIfAborted();
            accessStatus=' · 堆物复核未完成，请现场核实';accessFailed=true;
            lastResult.findings[4].condition_note+=' 堆物位置复核未完成，请现场核实。';
          }
        }
        lastRun={model:custom?.name||model,depth:depthSel.selectedOptions[0].textContent,
          time:new Date().toLocaleString('zh-CN'),duration:seconds()};
        presentReport(lastResult,lastRun);
        if(key&&!accessFailed){
          reports.set(key,{data:lastResult,run:lastRun,at:Date.now()});
          if(reports.size>8)reports.delete(reports.keys().next().value);
        }else if(!$('reuse').checked)reports.clear();
        setStatus('分析完成 · '+seconds()+' 秒'+(attempt?' · 已修正格式':'')+accessStatus+'。请现场复核。');
        return;
      }
    }catch(err){
      if(id!==generation)return;
      renderEmpty();
      if(signal.aborted&&!timedOut){setStatus('分析已停止。');return;}
      showError(timedOut?'分析超时，请减少图片或更换模型。':errorText(err));
      if(answer){rawEl.textContent=answer;rawEl.style.display='block';}
      setStatus('分析未完成 · '+seconds()+' 秒');
    }finally{
      clearTimeout(timeout);clearInterval(timer);
      if(id===generation){resultEl.classList.remove('is-loading');runBtn.innerHTML=runLabel;controller=null;renderThumbs();}
    }
  });

  initCustomApiUi();updateDepthNotice();
  init().catch(function(err){setStatus('工作台初始化失败。');showError(errorText(err));});
})();
