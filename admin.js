(() => {
  const cfg=window.APP_CONFIG||{};
  const configured=cfg.SUPABASE_URL&&!cfg.SUPABASE_URL.includes("YOUR-PROJECT")&&cfg.SUPABASE_ANON_KEY&&!cfg.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");
  const db=configured&&window.supabase?window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY):null;
  const $=id=>document.getElementById(id);
  let currentUser=null, profile=null, submissions=[], selectedId=null, view="all";
  const statusNames={new:"جديدة",reviewing:"قيد المراجعة",assigned:"محالة",in_progress:"قيد المعالجة",resolved:"تمت المعالجة",closed:"مغلقة"};
  const typeNames={suggestion:"اقتراح",complaint:"شكوى",problem:"مشكلة",initiative:"مبادرة"};
  const showNotice=(el,msg,error=false)=>{el.classList.remove("hidden","error");if(error)el.classList.add("error");el.textContent=msg;};
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const date=s=>s?new Date(s).toLocaleString("ar-IQ"):"—";

  $("login-form").addEventListener("submit",async e=>{
    e.preventDefault();
    if(!db)return showNotice($("login-message"),"أضف بيانات Supabase في assets/config.js أولاً.",true);
    const {error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});
    if(error)return showNotice($("login-message"),"تعذر تسجيل الدخول. تحقق من البيانات أو من تفعيل حسابك.",true);
    await initSession();
  });
  $("logout-button").addEventListener("click",async()=>{await db.auth.signOut();location.reload();});
  $("refresh-button").addEventListener("click",loadSubmissions);
  $("search-input").addEventListener("input",renderList);
  $("status-filter").addEventListener("change",renderList);
  const setView=v=>{view=v;$("tab-all").classList.toggle("active",v==="all");$("tab-mine").classList.toggle("active",v==="mine");renderList();};
  $("tab-all").addEventListener("click",()=>setView("all"));
  $("tab-mine").addEventListener("click",()=>setView("mine"));
  const canManage=()=>profile&&(profile.role==="admin"||profile.role==="manager");
  async function copyText(text,btn){
    let ok=false;
    try{await navigator.clipboard.writeText(text);ok=true;}catch(e){try{const t=document.createElement("textarea");t.value=text;t.style.position="fixed";t.style.opacity="0";document.body.appendChild(t);t.select();ok=document.execCommand("copy");t.remove();}catch(_){}}
    const old=btn.textContent;btn.textContent=ok?"تم النسخ ✓":"تعذر النسخ";setTimeout(()=>{btn.textContent=old;},1800);
  }

  async function initSession(){
    if(!db)return;
    const {data:{user}}=await db.auth.getUser();
    if(!user){$("login-view").classList.remove("hidden");$("dashboard-view").classList.add("hidden");return;}
    const {data:p,error}=await db.from("sg_profiles").select("id,display_name,role,active").eq("id",user.id).single();
    if(error||!p||!p.active){await db.auth.signOut();$("login-view").classList.remove("hidden");return showNotice($("login-message"),"هذا الحساب غير مخوّل للدخول إلى لوحة الإدارة.",true);}
    currentUser=user;profile=p;
    $("login-view").classList.add("hidden");$("dashboard-view").classList.remove("hidden");
    $("welcome-user").textContent=`مرحباً ${p.display_name||user.email} · ${p.role==="admin"?"مدير النظام":p.role==="manager"?"مسؤول":"مشرف"}`;
    if(canManage()){$("blocked-button").classList.remove("hidden");$("blocked-button").onclick=renderBlocked;}
    await loadSubmissions();
  }
  async function renderBlocked(){
    selectedId=null;renderList();
    const {data,error}=await db.from("sg_blocked_ips").select("network,reason,created_at").order("created_at",{ascending:false});
    if(error)return($("detail-panel").innerHTML='<p class="muted">تعذر تحميل القائمة.</p>');
    $("detail-panel").innerHTML=`<div class="detail-title"><h2>عناوين IP المحظورة</h2></div>${(data||[]).length?(data||[]).map(b=>`<div class="reply-item"><b dir="ltr">${esc(b.network)}</b>${b.reason?` · ${esc(b.reason)}`:""}<small>${date(b.created_at)}</small><div><button type="button" class="button button-outline button-small" data-unblock="${esc(b.network)}">رفع الحظر</button></div></div>`).join(""):'<p class="muted">لا توجد عناوين محظورة.</p>'}<div id="detail-message" class="notice hidden" role="status"></div>`;
    document.querySelectorAll("[data-unblock]").forEach(btn=>btn.addEventListener("click",async()=>{
      if(!confirm("رفع الحظر عن هذا العنوان؟"))return;
      const {error:e}=await db.rpc("sg_unblock_ip",{p_network:btn.dataset.unblock});
      if(e)return showNotice($("detail-message"),"تعذر رفع الحظر.",true);
      renderBlocked();
    }));
  }
  async function loadSubmissions(){
    const {data,error}=await db.from("sg_submissions").select("id,reference_number,type,category,title,content,is_anonymous,student_name,class_name,id_card_path,status,public_update,assigned_to,pinned,pinned_at,created_at,updated_at").order("pinned",{ascending:false}).order("created_at",{ascending:false}).limit(300);
    if(error){$("message-list").innerHTML='<p class="muted">تعذر تحميل الرسائل. تحقق من سياسات الصلاحيات.</p>';return;}
    submissions=data||[];renderStats();renderList();
    if(selectedId){const found=submissions.find(x=>x.id===selectedId);if(found)renderDetail(found);else selectedId=null;}
  }
  function renderStats(){
    $("stat-total").textContent=submissions.length;
    $("stat-new").textContent=submissions.filter(x=>x.status==="new").length;
    $("stat-progress").textContent=submissions.filter(x=>["reviewing","assigned","in_progress"].includes(x.status)).length;
    $("stat-done").textContent=submissions.filter(x=>["resolved","closed"].includes(x.status)).length;
    $("count-all").textContent=submissions.length;
    $("count-mine").textContent=submissions.filter(x=>x.assigned_to===currentUser?.id).length;
  }
  function renderList(){
    const q=$("search-input").value.trim().toLowerCase(), st=$("status-filter").value;
    const rows=submissions.filter(x=>(view!=="mine"||x.assigned_to===currentUser.id)&&(!st||x.status===st)&&(!q||`${x.title} ${x.reference_number} ${x.category}`.toLowerCase().includes(q)));
    $("message-list").innerHTML=rows.length?rows.map(x=>`<button class="message-item ${selectedId===x.id?"active":""}" data-id="${x.id}"><strong>${x.pinned?"📌 ":""}${esc(x.title)}</strong><div class="message-meta"><span>${esc(typeNames[x.type]||x.type)}</span><span>•</span><span>${esc(statusNames[x.status]||x.status)}</span></div><div class="message-meta"><span>${esc(x.reference_number)}</span><span>•</span><span>${date(x.created_at)}</span></div></button>`).join(""):'<p class="muted">لا توجد رسائل مطابقة.</p>';
    document.querySelectorAll(".message-item").forEach(b=>b.addEventListener("click",()=>{selectedId=b.dataset.id;renderList();renderDetail(submissions.find(x=>x.id===selectedId));}));
  }
  async function renderDetail(x){
    if(!x)return;
    const {data:replies}=await db.from("sg_responses").select("id,message,is_public,created_at,sg_profiles(display_name)").eq("submission_id",x.id).eq("is_public",true).order("created_at",{ascending:true});
    const {data:staff}=await db.from("sg_profiles").select("id,display_name,role").eq("active",true).order("display_name");
    const assigned=staff||[];
    let idUrl=null;
    if(canManage()&&x.id_card_path){const {data:s}=await db.storage.from("sg-id-cards").createSignedUrl(x.id_card_path,300);idUrl=s?.signedUrl||null;}
    let ipInfo=null;
    if(canManage()){const {data:info}=await db.rpc("sg_submission_ip_info",{p_submission_id:x.id});ipInfo=info||null;}
    $("detail-panel").innerHTML=`
      <div class="detail-title"><div><span class="eyebrow" dir="ltr">${esc(x.reference_number)}</span> <button type="button" id="copy-ref" class="button button-outline button-small">نسخ الرقم</button><h2>${x.pinned?"📌 ":""}${esc(x.title)}</h2></div><span class="status-pill">${esc(statusNames[x.status]||x.status)}</span></div>
      <div class="detail-meta"><div>نوع الرسالة<b>${esc(typeNames[x.type]||x.type)}</b></div><div>التصنيف<b>${esc(x.category)}</b></div><div>هوية المرسل<b>${x.is_anonymous?"مجهول الهوية":esc(x.student_name||"اسم غير متوفر")}</b></div><div>الصف والشعبة<b>${esc(x.class_name||"غير محدد")}</b></div><div>تاريخ الإرسال<b>${date(x.created_at)}</b></div><div>آخر تحديث<b>${date(x.updated_at)}</b></div>${canManage()?`<div>هوية الطالب<b>${idUrl?`<a href="${esc(idUrl)}" target="_blank" rel="noopener">عرض الهوية</a>`:"غير مرفقة"}</b></div>`:""}</div>
      <div class="detail-body">${esc(x.content)}</div>${canManage()&&idUrl?`<div class="id-preview" style="margin:14px 0"><b>صورة الهوية المرفقة</b><a href="${esc(idUrl)}" target="_blank" rel="noopener"><img src="${esc(idUrl)}" alt="صورة هوية الطالب" style="display:block;max-width:100%;width:420px;margin-top:8px;border:1px solid #ccc;border-radius:8px"></a></div>`:""}
      <div><b>الإفادة الظاهرة للطالب</b><p>${esc(x.public_update||"لا توجد إفادة منشورة.")}</p></div>
      <div class="reply-list">${(replies||[]).map(r=>`<div class="reply-item">${esc(r.message)}<small>${esc(r.sg_profiles?.display_name||"الإدارة")} · ${date(r.created_at)}</small></div>`).join("")}</div>
      <div class="admin-actions">
        <label>حالة الرسالة<select id="edit-status">${Object.entries(statusNames).map(([k,v])=>`<option value="${k}" ${x.status===k?"selected":""}>${v}</option>`).join("")}</select></label>
        <label>إحالة إلى مسؤول<select id="edit-assignee"><option value="">غير محالة</option>${assigned.map(p=>`<option value="${p.id}" ${x.assigned_to===p.id?"selected":""}>${esc(p.display_name)} (${esc(p.role)})</option>`).join("")}</select></label>
        <label>إفادة مختصرة تظهر للطالب<textarea id="edit-public-update" maxlength="1000" placeholder="اكتب تحديثاً مناسباً لصاحب الرسالة...">${esc(x.public_update||"")}</textarea></label>
        <button id="save-detail" class="button button-primary">حفظ التغييرات</button>
        <label>إضافة رد يظهر للطالب<textarea id="new-reply" maxlength="2000" placeholder="اكتب رد الإدارة..."></textarea></label>
        <button id="send-reply" class="button button-dark">نشر الرد</button>
        ${canManage()?`<div class="danger-zone"><button type="button" id="pin-btn" class="button button-outline">${x.pinned?"إلغاء التثبيت":" تثبيت المقترح"}</button>${ipInfo&&ipInfo.ip?`<button type="button" id="ip-btn" class="button button-outline">${ipInfo.blocked?"رفع حظر الـ IP":"🚫 حظر الـ IP المرتبط بالرسالة"}</button>`:""}<button type="button" id="delete-btn" class="button button-danger">🗑 حذف المقترح</button></div>`:""}
        <div id="detail-message" class="notice hidden" role="status"></div>
      </div>`;
    $("copy-ref").addEventListener("click",()=>copyText(x.reference_number,$("copy-ref")));
    if(canManage()){
      $("pin-btn").addEventListener("click",async()=>{
        const {error}=await db.from("sg_submissions").update({pinned:!x.pinned,pinned_at:!x.pinned?new Date().toISOString():null}).eq("id",x.id);
        if(error)return showNotice($("detail-message"),"تعذر تغيير التثبيت.",true);
        await loadSubmissions();
      });
      if($("ip-btn"))$("ip-btn").addEventListener("click",async()=>{
        if(ipInfo.blocked){
          return showNotice($("detail-message"),"لرفع الحظر استخدم زر «قائمة الـ IP المحظورة» أعلى الصفحة.",false);
        }
        if(!confirm("سيُمنع هذا الجهاز/الشبكة من إرسال أي رسائل جديدة. قد تتأثر أجهزة أخرى تشترك بنفس الشبكة (مثل واي فاي المدرسة). متابعة؟"))return;
        const {error}=await db.rpc("sg_block_submission_ip",{p_submission_id:x.id,p_reason:"محتوى غير لائق: "+x.reference_number});
        if(error)return showNotice($("detail-message"),"تعذر حظر الـ IP.",true);
        await renderDetail(x);
      });
      $("delete-btn").addEventListener("click",async()=>{
        if(!confirm("هل أنت متأكد من حذف هذه الشكوى نهائياً مع ردودها؟ لا يمكن التراجع."))return;
        const {error,count}=await db.from("sg_submissions").delete({count:"exact"}).eq("id",x.id);
        if(error||!count)return showNotice($("detail-message"),"تعذر الحذف. قد لا تملك الصلاحية.",true);
        if(x.id_card_path)await db.storage.from("sg-id-cards").remove([x.id_card_path]);
        selectedId=null;
        $("detail-panel").innerHTML='<div class="empty-detail"><span>✉</span><h2>تم حذف الرسالة</h2><p>اختر رسالة أخرى.</p></div>';
        await loadSubmissions();
      });
    }
    $("save-detail").addEventListener("click",async()=>{
      const update={status:$("edit-status").value,assigned_to:$("edit-assignee").value||null,public_update:$("edit-public-update").value.trim()||null,updated_at:new Date().toISOString()};
      const {error}=await db.from("sg_submissions").update(update).eq("id",x.id);
      if(error)return showNotice($("detail-message"),"تعذر حفظ التغييرات. قد لا تملك الصلاحية المطلوبة.",true);
      showNotice($("detail-message"),"تم حفظ التغييرات.");await loadSubmissions();
    });
    $("send-reply").addEventListener("click",async()=>{
      const message=$("new-reply").value.trim();if(message.length<2)return showNotice($("detail-message"),"اكتب رداً قبل النشر.",true);
      const {error}=await db.from("sg_responses").insert({submission_id:x.id,author_id:currentUser.id,message,is_public:true});
      if(error)return showNotice($("detail-message"),"تعذر نشر الرد. تحقق من صلاحيات حسابك.",true);
      showNotice($("detail-message"),"تم نشر الرد.");await renderDetail(x);
    });
  }
  if(db){db.auth.onAuthStateChange(()=>{});initSession();}
  else {showNotice($("login-message"),"قبل الاستخدام: أضف رابط Supabase والمفتاح العام في assets/config.js.",true);}
})();
