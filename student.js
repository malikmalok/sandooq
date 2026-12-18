(() => {
  const cfg = window.APP_CONFIG || {};
  const configured = cfg.SUPABASE_URL && !cfg.SUPABASE_URL.includes("YOUR-PROJECT") &&
    cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");
  const client = configured && window.supabase ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;
  const $ = (id) => document.getElementById(id);
  const show = (el, msg, error=false) => { el.classList.remove("hidden","error"); if(error) el.classList.add("error"); el.textContent=msg; };
  const form = $("submission-form");
  // الهاتف: الكاميرا فقط (لا معرض). الحاسوب: اختيار ملف عادي.
  const isPhone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints>1 && matchMedia("(pointer:coarse)").matches);
  const idInput = $("id-card");
  if(isPhone){ idInput.setAttribute("capture","environment"); $("id-hint").textContent="على الهاتف يجب التقاط صورة الهوية مباشرة بالكاميرا. سيتم فحصها تلقائياً."; }
  const toDataUrl = (file)=>new Promise((res,rej)=>{
    const img=new Image(), u=URL.createObjectURL(file);
    img.onload=()=>{const k=Math.min(1,1600/Math.max(img.width,img.height));const c=document.createElement("canvas");c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);c.getContext("2d").drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(u);res(c.toDataURL("image/jpeg",0.85));};
    img.onerror=()=>rej(new Error("bad image")); img.src=u;
  });
  const identityInputs = document.querySelectorAll('input[name="identity"]');
  identityInputs.forEach(input => input.addEventListener("change", () => {
    const named = document.querySelector('input[name="identity"]:checked').value === "named";
    $("student-name-wrap").classList.toggle("hidden", !named);
    $("student-name").required = named;
  }));

  // ---- عداد الأحرف ----
  const counters=[];
  ["title","content","class-name","student-name"].forEach(id=>{
    const el=$(id); if(!el) return;
    const max=Number(el.getAttribute("maxlength")); if(!max) return;
    const c=document.createElement("small"); c.className="char-counter";
    (el.closest("label")||el.parentNode).appendChild(c);
    const upd=()=>{const n=el.value.length;c.textContent=n+" / "+max+" حرف";c.classList.toggle("warn",n>=max*0.9&&n<max);c.classList.toggle("max",n>=max);};
    el.addEventListener("input",upd); upd(); counters.push(upd);
  });
  form.addEventListener("reset",()=>setTimeout(()=>counters.forEach(f=>f()),0));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const message = $("form-message"), button=$("send-button");
    if (!client) return show(message,"لم تُضبط بيانات Supabase بعد. افتح assets/config.js وأضف رابط المشروع والمفتاح العام.",true);
    const identity = document.querySelector('input[name="identity"]:checked').value;
    const payload = {
      p_type: $("type").value,
      p_category: $("category").value,
      p_title: $("title").value.trim(),
      p_content: $("content").value.trim(),
      p_class_name: $("class-name").value.trim() || null,
      p_is_anonymous: identity === "anonymous",
      p_student_name: identity === "named" ? $("student-name").value.trim() : null
    };
    if(payload.p_content.length < 10) return show(message,"يرجى كتابة تفاصيل لا تقل عن 10 أحرف.",true);
    const file=idInput.files[0];
    if(!file) return show(message,"رفع صورة الهوية إلزامي.",true);
    if(!file.type.startsWith("image/")) return show(message,"يجب أن تكون الهوية صورة.",true);
    // على الهاتف: رفض الصور القديمة من المعرض (الكاميرا تعطي صورة حديثة جداً)
    if(isPhone && file.lastModified && Date.now()-file.lastModified>10*60*1000) return show(message,"على الهاتف يجب التقاط الصورة من الكاميرا مباشرة، لا من المعرض.",true);
    button.disabled=true; button.textContent="جارٍ فحص الهوية...";
    const reset=()=>{button.disabled=false; button.textContent="إرسال الرسالة";};
    let path;
    try{
      const dataUrl=await toDataUrl(file);
      const r=await fetch(cfg.SUPABASE_URL+"/functions/v1/sg-verify-id",{method:"POST",headers:{"Content-Type":"application/json",apikey:cfg.SUPABASE_ANON_KEY,Authorization:"Bearer "+cfg.SUPABASE_ANON_KEY},body:JSON.stringify({image:dataUrl})});
      const v=await r.json();
      if(!v.ok){reset(); return show(message,v.error||"تعذر قبول صورة الهوية.",true);}
      path=v.path;
    }catch(e){reset(); return show(message,"تعذر فحص الهوية. حاول مجدداً.",true);}
    button.textContent="جارٍ إرسال الرسالة...";
    payload.p_id_card_path=path;
    const {data,error}=await client.rpc("submit_suggestion",payload);
    button.disabled=false; button.textContent="إرسال الرسالة";
    if(error && String(error.message||"").includes("IP_BLOCKED")) return show(message,"تعذر الإرسال: تم تقييد الإرسال من هذا الجهاز/الشبكة من قبل الإدارة. إن كنت ترى أن ذلك خطأ، تواصل مع إدارة المدرسة.",true);
    if(error) return show(message,"تعذر إرسال الرسالة. تحقق من الاتصال وحاول مجدداً. إذا استمرت المشكلة، تواصل مع إدارة المدرسة.",true);
    const result=Array.isArray(data)?data[0]:data;
    if(!result || !result.reference_number) return show(message,"لم يصل تأكيد الإرسال. لا تعِد الإرسال قبل مراجعة الإدارة.",true);
    form.reset(); $("student-name-wrap").classList.add("hidden"); $("student-name").required=false;
    message.classList.remove("hidden","error");
    message.innerHTML=`<strong>تم استلام رسالتك بنجاح.</strong><p>رقم المتابعة:</p><div class="copy-row"><b class="copy-value" dir="ltr">${escapeHtml(result.reference_number)}</b><button type="button" class="button button-dark button-small" id="copy-ref">نسخ الرقم</button></div><p>احتفظ بهذا الرقم لمتابعة رسالتك لاحقاً.</p>`;
    $("copy-ref").addEventListener("click", () => copyText(result.reference_number, $("copy-ref")));
  });

  $("track-form").addEventListener("submit", async (event)=>{
    event.preventDefault();
    const box=$("track-result");
    if(!client) return show(box,"لم تُضبط بيانات Supabase بعد.",true);
    const ref=$("track-reference").value.trim();
    const {data,error}=await client.rpc("track_suggestion",{p_reference_number:ref});
    if(error || !data || (Array.isArray(data)&&!data.length)) return show(box,"لم نعثر على رسالة مطابقة. تحقق من رقم المتابعة.",true);
    const item=Array.isArray(data)?data[0]:data;
    const replies=(item.public_replies||[]).map(r=>`<p><b>رد الإدارة:</b> ${escapeHtml(r.message)}</p>`).join("");
    box.classList.remove("hidden","error");
    box.innerHTML=`<b>${escapeHtml(item.title)}</b><p>الحالة: <span class="status-pill">${escapeHtml(statusLabel(item.status))}</span></p><p>${escapeHtml(item.public_update||"لا توجد إفادة إضافية حالياً.")}</p>${replies||"<small>لا توجد ردود منشورة حتى الآن.</small>"}`;
  });

  async function copyText(text, btn){
    let ok=false;
    try{ await navigator.clipboard.writeText(text); ok=true; }catch(e){
      try{ const t=document.createElement("textarea"); t.value=text; t.style.position="fixed"; t.style.opacity="0"; document.body.appendChild(t); t.select(); ok=document.execCommand("copy"); t.remove(); }catch(_){}
    }
    const old=btn.textContent; btn.textContent=ok?"تم النسخ ✓":"تعذر النسخ";
    setTimeout(()=>{btn.textContent=old;},2000);
  }
  function statusLabel(s){return ({new:"جديدة",reviewing:"قيد المراجعة",assigned:"محالة إلى مسؤول",in_progress:"قيد المعالجة",resolved:"تمت المعالجة",closed:"مغلقة"})[s]||s;}
  function escapeHtml(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
})();