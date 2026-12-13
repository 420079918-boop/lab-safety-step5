(() => {
  'use strict';
  const providers = [
    ['STEP_KEY','阶跃星辰 Step'],['DEEPSEEK_KEY','DeepSeek'],['QWEN_KEY','阿里云百炼'],
    ['COMMANDCODE_KEY','Command Code'],['ARK_KEY','火山方舟 Seedance']
  ];
  const el = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  };
  function button(label, action, primary=false) {
    const b = el('button', label, 'btn '+(primary?'btn-primary':'btn-secondary'));
    b.type='button'; b.onclick=action;
    return b;
  }
  const row = (...items) => {
    const r = el('div',null,'tmRow');r.append(...items);return r;
  };
  const title = text => el('strong',text,'tmTitle');
  function card(label, description, ...actions) {
    const main=el('div',null,'tmMain');
    main.append(title(label),el('small',description));
    const c=row(main,...actions);c.classList.add('tmCard');return c;
  }
  const format = r => [r.kind==='video'?'视频':'分析报告',r.author,new Date(r.created).toLocaleString('zh-CN',{hour12:false}),
    ({running:'生成中',queued:'排队中',failed:'未完成',succeeded:'已完成',completed:'已完成',submitted:'已提交',expired:'已过期',cancelled:'已取消',success:'已完成'})[r.status]||r.status].filter(Boolean).join(' · ');

  window.createTeamPanel = ({request,choose,current,photo}) => {
    const dialog=el('dialog',null,'detail-dialog');
    dialog.id='teamPanel'; dialog.setAttribute('aria-labelledby','tmHeading');
    const heading=el('h2','我的小组');heading.id='tmHeading';
    const tabs=row(), content=el('section'), status=el('div');
    status.setAttribute('role','status');
    dialog.append(row(heading,button('关闭',()=>reset())),tabs,status,content);
    dialog.addEventListener('paste',e=>e.stopPropagation());
    document.body.append(dialog);
    let version=0, busy=false;
    const objectURLs=new Set();
    function clean(){
      for(const url of objectURLs)URL.revokeObjectURL(url);
      objectURLs.clear();
      version++; busy=false;
      content.querySelectorAll('input').forEach(x=>x.value='');
      content.replaceChildren(); tabs.replaceChildren();status.textContent='';
    }
    function reset(){ clean();dialog.close(); }
    dialog.onclose=()=>{if(!dialog.open)clean();};
    async function run(load,done,msg='正在加载…'){
      if(busy||!dialog.open)return;
      const v=version, {id,user}=current();
      const active=()=>dialog.open&&version===v&&current().user===user&&current().id===id;
      busy=true;status.textContent=msg;content.inert=true;tabs.inert=true;
      try {
        const data=await load();
        if(active()){
          busy=false;content.inert=tabs.inert=false;status.textContent='';
          await done(data);
        }
      } catch(e) {
        if(active()) status.textContent=e.message||'操作未完成，请重试。';
      } finally {
        if(version===v){
          if(dialog.open&&!active())reset();
          else if(busy){busy=false;content.inert=tabs.inert=false;}
        }
      }
    }
    const switchTo=id=>run(()=>choose(id),reset,'正在进入小组…');
    function show(tab){
      clean();content.inert=tabs.inert=false;
      const c=current();
      if(!c.user){reset();return;}
      if(!dialog.open)dialog.showModal();
      dialog.scrollTop=0;
      const options=[['teams','小组列表'],['create','创建小组']];
      if(c.allowed)options.push(['records','组内记录']);
      if(c.admin&&c.id!=='default')options.push(['keys','管理 API']);
      for(const [key,label] of options){
        const b=button(label,()=>show(key),key===tab);
        if(key===tab)b.setAttribute('aria-current','page');
        tabs.append(b);
      }
      if(tab==='create')editKeys(null);
      else if(tab==='keys'&&c.admin&&c.id!=='default'){
        run(()=>request('team-keys',{team:c.id}),data=>editKeys(data.configured));
      }else if(tab==='records'&&c.allowed){
        content.append(el('p',c.name+' · 所有组员均可查看本组共享记录及已保存的原图，请勿外传。'));
        loadRecords();
      }else run(()=>request('teams',{}),list);
    }
    function list({teams}){
      const c=current();
      const search=el('input');search.type='search';search.placeholder='搜索组名或创建人';
      search.setAttribute('aria-label',search.placeholder);
      const results=el('div');
      content.append(search,el('p','申请由小组创建者审批。所有成员均可查看本组记录及共享原图，并可使用本组已配置的方舟视频服务。'),results);
      const draw=()=>{
        results.replaceChildren();
        const q=search.value.trim().toLowerCase();
        for(const t of teams){
          if(!(t.name+' '+t.owner).toLowerCase().includes(q))continue;
          const joined=['member','owner'].includes(t.state);
          const here=joined&&c.allowed&&t.id===c.id;
          const meta='创建者 '+t.owner+(t.state==='owner'?' · 我管理的小组':joined?' · 已加入':'');
          let action;
          if(here)action=el('span','当前小组','tmTag');
          else if(joined)action=button('进入小组',()=>switchTo(t.id),true);
          else if(t.state==='pending')action=el('span','等待审批','tmTag');
          else action=button('申请加入',()=>run(()=>request('team-apply',{team:t.id}),()=>{
            t.state='pending';draw();status.textContent='已向「'+t.name+'」提交申请。';
          },'正在提交申请…'));
          results.append(card(t.name,meta,action));
        }
        if(!results.children.length)results.append(el('p','没有找到匹配的小组。'));
      };
      search.oninput=draw;draw();
      if(c.admin)content.append(el('p','在工作台的「入组审批与额度」窗口审批本组申请、管理成员和每日额度。'));
    }
    function editKeys(configured){
      const creating=configured===null, c=current();
      const name=el('input');name.placeholder='输入小组名称';name.autocomplete='off';
      if(creating){
        const label=el('label','小组名称');label.append(name);content.append(label);
      }else content.append(title(c.name));
      content.append(el('p','由创建者提供密钥并承担调用费用。所有组员都可使用已配置的分析模型及方舟视频服务，并查看本组记录和共享原图。请至少保留一项配置。'));
      const fields=providers.map(([key,label])=>{
        const field=el('label',label),input=el('input'),remove=el('input');
        input.type='password';input.autocomplete='new-password';input.spellcheck=false;
        const exists=configured?.includes(key);
        input.placeholder=exists?'已配置，留空保留原密钥':'未配置，粘贴密钥';
        field.append(input);content.append(field);
        if(exists){
          const box=el('label',null,'tmRemove');remove.type='checkbox';
          box.append(remove,'移除 '+label+' 密钥');content.append(box);
          remove.onchange=()=>{input.disabled=remove.checked;input.value='';};
        }
        return {key,input,remove};
      });
      const save=()=>{
        const keys={};
        for(const {key,input,remove} of fields){
          if(remove.checked)keys[key]='';
          else if(input.value.trim())keys[key]=input.value.trim();
        }
        const group=name.value.trim();
        if(creating&&!group){status.textContent='请填写小组名称。';return;}
        if(!providers.some(([key])=>keys[key]??configured?.includes(key))){
          status.textContent='请至少配置一个服务的密钥。';return;
        }
        if(!Object.keys(keys).length){status.textContent='没有需要更新的密钥。';return;}
        if(Object.values(keys).includes('')&&!confirm('确认移除勾选的密钥？对应服务将停止使用。'))return;
        fields.forEach(({input})=>input.value='');
        run(()=>request(creating?'team-create':'team-keys',creating?{name:group,keys}:{team:c.id,keys}),
          data=>{version++;switchTo(creating?data.id:c.id);},'正在保存…');
      };
      content.append(row(button(creating?'创建并进入':'保存配置',save,true)));
    }
    function loadRecords(before,moreButton){
      run(()=>request('records',before?{before}:{}),data=>{
        moreButton?.remove();
        if(!data.records.length&&!before)content.append(el('p','本组暂无记录。'));
        for(const item of data.records){
          content.append(card(item.summary||'未填写摘要',format(item),button('查看详情',()=>{
            run(()=>request('record',{id:item.id}),data=>detail(data.record));
          })));
        }
        if(data.more&&data.records.length){
          const next=button('加载更早的记录',()=>loadRecords(data.records.at(-1).id,next));
          content.append(next);
        }
      });
    }
    function originals(recordId,photos){
      if(!Array.isArray(photos)||!photos.length)return;
      const group=el('div',null,'tmPhotos');
      group.append(title('共享原图'),el('p','本组成员可以查看和下载这些原图。'));
      const v=version,{id,user}=current();
      const active=()=>v===version&&dialog.open&&current().id===id&&current().user===user&&current().allowed;
      photos.forEach((meta,i)=>{
        const block=el('div',null,'tmCard');
        const kb=Number(meta.size)/1024;
        const label='原图 '+(i+1);
        const size=kb>=1024?(kb/1024).toFixed(1)+' MB':Math.ceil(kb)+' KB';
        const note=el('small');note.setAttribute('role','status');
        const load=button('加载原图',async()=>{
          if(!active()||load.disabled)return;
          load.disabled=true;note.textContent='正在加载…';
          try{
            const blob=await photo(recordId,i);
            if(!active())return;
            const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'})[meta.type];
            if(!ext||!blob.size||blob.size!==meta.size)throw Error();
            const url=URL.createObjectURL(blob.slice(0,blob.size,meta.type));
            objectURLs.add(url);
            const preview=el('img'),download=el('a','下载原图');
            preview.alt=label;preview.onerror=()=>{note.textContent='浏览器无法预览这张图片，可下载查看。';};
            preview.src=url;download.href=url;
            download.download='记录-'+recordId+'-原图-'+(i+1)+'.'+ext;
            note.textContent='';load.replaceWith(download);
            block.append(preview);
          }catch{
            if(active()){note.textContent='原图加载失败，请确认组内权限后重试。';load.disabled=false;}
          }
        });
        block.append(row(title(label+' · '+size),load),note);group.append(block);
      });
      content.append(group);
    }
    function detail(r){
      const d=r.detail||{},report=d.report||{};
      content.replaceChildren(button('返回记录列表',()=>show('records')),el('p',format(r)),title(report.summary||r.summary));
      const para=(node,label,val)=>{
        if(val===undefined||val===null||val==='')return;
        const p=el('p');p.append(el('b',label+'  '),String(val));node.append(p);
      };
      para(content,'错误信息',d.error);
      if(!d.photos?.length)content.append(el('p','此记录未保存原图。'));
      originals(r.id,d.photos);
      if(Array.isArray(d.conditions)){
        const labels=['个人防护','化学品管理','消防安全','用电安全','通道','废弃物'];
        d.conditions.forEach((value,i)=>para(content,labels[i]||'现场条件',value));
      }
      para(content,'模型',Array.isArray(d.models)?d.models.join('、'):d.models);
      para(content,'范围',d.scope);
      for(const f of report.findings||[]){
        const block=el('article',null,'tmCard');
        block.append(title([f.category,f.status,f.level].filter(Boolean).join(' · ')));
        para(block,'置信度',f.confidence);
        para(block,'可见性',f.visibility);
        para(block,'来源',f.sources?.map(s=>'图 '+s.image).join('、'));
        para(block,'识别依据',f.evidence);
        para(block,f.disagreement?'分歧说明':'风险研判',f.assessment);
        para(block,'处置建议',f.recommendation);
        para(block,'条件核验',f.condition_note);
        content.append(block);
      }
      para(content,'后续动作',report.overall);
      para(content,'说明',report.disclaimer);
      if(d.report){
        const raw=el('details');
        raw.append(el('summary','查看原始报告'),el('pre',JSON.stringify(d.report,null,2)));
        content.append(raw);
      }
      para(content,'视频提示词',d.prompt);
      para(content,'任务编号',d.taskId);
      if(typeof d.url==='string'&&/^https:\/\//i.test(d.url)){
        const link=el('a','打开成片');link.href=d.url;link.target='_blank';link.rel='noopener noreferrer';
        content.append(link,el('p','成片链接有时效，请及时保存。'));
      }
      dialog.scrollTop=0;
    }
    return {open:show,reset};
  };
})();
