(() => {
  if (window.__BETNA_CHATBOT_LOADED__) return;
  window.__BETNA_CHATBOT_LOADED__ = true;

  const style = document.createElement("style");
  style.textContent = `
    #betna-chat-launcher{position:fixed;bottom:20px;right:20px;z-index:999999;background:#222b36;color:#fff;border:0;border-radius:999px;padding:14px 20px;font:600 15px Arial,sans-serif;box-shadow:0 5px 18px #0003;cursor:pointer}
    #betna-chat-panel{position:fixed;bottom:82px;right:20px;z-index:999999;width:min(360px,calc(100vw - 28px));height:min(520px,calc(100vh - 120px));background:#fff;border:1px solid #e4dfd5;border-radius:18px;box-shadow:0 12px 40px #0003;display:none;overflow:hidden;font-family:Arial,sans-serif;color:#222b36}
    #betna-chat-head{background:#222b36;color:#fff;padding:16px;font-weight:700;display:flex;justify-content:space-between;align-items:center}
    #betna-chat-close{background:transparent;border:0;color:#fff;font-size:22px;cursor:pointer}
    #betna-chat-body{height:calc(100% - 122px);overflow:auto;padding:14px;background:#faf9f6}
    .betna-msg{max-width:88%;padding:10px 12px;border-radius:13px;margin:8px 0;font-size:14px;line-height:1.55;white-space:pre-wrap}
    .betna-bot{background:#fff;border:1px solid #e4dfd5;margin-left:auto}
    .betna-user{background:#222b36;color:#fff;margin-right:auto}
    #betna-chat-actions{padding:10px;border-top:1px solid #eee;display:flex;gap:7px;flex-wrap:wrap;background:#fff}
    .betna-action{border:1px solid #222b36;background:#fff;color:#222b36;border-radius:18px;padding:8px 11px;font-size:12px;cursor:pointer}
    #betna-chat-form{display:flex;gap:7px;padding:10px;border-top:1px solid #eee;background:#fff}
    #betna-chat-input{min-width:0;flex:1;border:1px solid #ddd;border-radius:18px;padding:10px;font-size:14px;outline:none}
    #betna-chat-send{border:0;background:#222b36;color:#fff;border-radius:18px;padding:0 15px;cursor:pointer}
  `;
  document.head.appendChild(style);

  const launcher = document.createElement("button");
  launcher.id = "betna-chat-launcher";
  launcher.type = "button";
  launcher.textContent = "محتاج مساعدة؟";
  const panel = document.createElement("section");
  panel.id = "betna-chat-panel";
  panel.dir = "rtl";
  panel.innerHTML = `
    <div id="betna-chat-head"><span>مساعد بيتنا</span><button id="betna-chat-close" aria-label="إغلاق">×</button></div>
    <div id="betna-chat-body" aria-live="polite"></div>
    <div id="betna-chat-actions">
      <button class="betna-action" data-q="عايز أعرف تفاصيل المنتجات">المنتجات</button>
      <button class="betna-action" data-q="عايز أتابع طلبي">متابعة طلب</button>
      <button class="betna-action" data-q="عايز أكلم خدمة العملاء">خدمة العملاء</button>
    </div>
    <form id="betna-chat-form"><input id="betna-chat-input" placeholder="اكتب سؤالك هنا..." autocomplete="off"><button id="betna-chat-send" type="submit">إرسال</button></form>
  `;
  document.body.append(launcher, panel);

  const body = panel.querySelector("#betna-chat-body");
  const input = panel.querySelector("#betna-chat-input");
  const addMessage = (text, who) => {
    const item = document.createElement("div");
    item.className = "betna-msg " + (who === "user" ? "betna-user" : "betna-bot");
    item.textContent = text;
    body.appendChild(item);
    body.scrollTop = body.scrollHeight;
  };
  const reply = (question) => {
    const q = question.trim();
    if (!q) return;
    addMessage(q, "user");
    const lower = q.toLowerCase();
    let answer = "شكرًا لتواصلك مع بيتنا ❤️ اكتب لنا اسم المنتج أو تفاصيل استفسارك، وفريق خدمة العملاء هيساعدك.\n\nملاحظة: لسه بنجهّز ربط المساعد ببيانات المنتجات والطلبات عشان يقدر يديك إجابات دقيقة.";
    if (q.includes("متابعة") || q.includes("طلبي") || q.includes("طلب")) {
      answer = "لمتابعة طلبك، ابعت رقم الطلب أو رقم الموبايل المستخدم في الشراء لخدمة العملاء. مش هنطلب منك أي بيانات دفع أو كلمة مرور.";
    } else if (q.includes("خدمة العملاء") || q.includes("أكلم") || q.includes("التواصل")) {
      answer = "أكيد. اكتب استفسارك هنا، أو استخدم وسيلة التواصل الموجودة في صفحة تواصل معنا على متجر بيتنا.";
    } else if (q.includes("منتج") || q.includes("المنتجات") || q.includes("تفاصيل")) {
      answer = "قولّي اسم المنتج اللي بتسأل عنه، أو ابعت رابطه من المتجر. ربط بيانات المنتجات بالمساعد لسه في مرحلة التجهيز.";
    }
    addMessage(answer, "bot");
  };

  launcher.addEventListener("click", () => { panel.style.display = "block"; });
  panel.querySelector("#betna-chat-close").addEventListener("click", () => { panel.style.display = "none"; });
  panel.querySelectorAll(".betna-action").forEach((button) => button.addEventListener("click", () => reply(button.dataset.q)));
  panel.querySelector("#betna-chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    reply(input.value);
    input.value = "";
  });
  addMessage("أهلًا بيك في بيتنا! 👋\nاختار من الأزرار أو اكتب سؤالك، وأنا هساعدك.", "bot");
})();