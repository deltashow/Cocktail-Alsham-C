const DB_URL = "https://cocktail-alsham-default-rtdb.firebaseio.com/";
const CASHIER_PIN = "5778";
const MAX_PAID_VISITS = 4; // 4 زيارات + الزيارة الـ 5 مجاناً
const SHARE_LINK = "https://bit.ly/Cocktail-Alsham";
const LOCAL_STORAGE_KEY = "cocktail_alsham_customers_v1";

const BRANCHES = {
  1: {
    name: "الفرع الأول — المركزية",
    address: "المركزية - أمام البنك الأهلي - بجوار حرب",
    phone: "01035415910",
    mapUrl: ""
  },
  2: {
    name: "الفرع الثاني — سافانا دمياط الجديدة",
    address: "سافانا - دمياط الجديدة",
    phone: "01094563667",
    mapUrl: "https://maps.app.goo.gl/CkEYwHyMvmn9YzH49?g_st=ic"
  }
};

let lastCustomerData = null;
let latestCardDataUrl = "";
let isCashierBusy = false;
let latestReportList = [];

function loopExistingGallerySlides() {
  const track = document.getElementById("marqueeTrack");
  if (!track || track.dataset.duplicated === "true") return;

  const originalItems = Array.from(track.children);
  originalItems.forEach((node) => {
    const clone = node.cloneNode(true);
    clone.setAttribute("aria-hidden", "true");
    track.appendChild(clone);
  });

  track.dataset.duplicated = "true";
}

function cleanPhone(phone) {
  let digits = (phone || "").replace(/\D/g, "");
  if (digits.startsWith("0020") && digits.length === 14) {
    digits = digits.slice(2);
  }
  if (digits.startsWith("20") && digits.length === 12) {
    digits = "0" + digits.slice(2);
  }
  if (digits.startsWith("1") && digits.length === 10) {
    digits = "0" + digits;
  }
  return digits;
}

function normalizeName(name) {
  return (name || "")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase();
}

function normalizeStamps(value) {
  const parsed = parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed < 0) return 0;
  return Math.min(MAX_PAID_VISITS, parsed);
}

function formatEgyptianWhatsApp(phone) {
  const cleaned = cleanPhone(phone);
  if (cleaned.startsWith("01") && cleaned.length === 11) {
    return "2" + cleaned;
  }
  if (cleaned.startsWith("20") && cleaned.length === 12) {
    return cleaned;
  }
  return cleaned;
}

function readLocalCustomersMap() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    return {};
  }
}

function writeLocalCustomer(key, payload) {
  if (!key) return;
  try {
    const map = readLocalCustomersMap();
    map[key] = payload;
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    // تجاهل أخطاء التخزين المحلي
  }
}

function removeLocalCustomer(key) {
  if (!key) return;
  try {
    const map = readLocalCustomersMap();
    delete map[key];
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(map));
  } catch (err) {
    // تجاهل أخطاء التخزين المحلي
  }
}

function clearAllLocalCustomers() {
  try {
    localStorage.removeItem(LOCAL_STORAGE_KEY);
  } catch (err) {
    // تجاهل أخطاء التخزين المحلي
  }
}

function getLocalCustomerByPhone(key) {
  const map = readLocalCustomersMap();
  return map[key] || null;
}

function findCustomerByName(nameQuery, remoteMap) {
  const target = normalizeName(nameQuery);
  if (!target) return null;

  const localMap = readLocalCustomersMap();
  const candidates = [];

  if (remoteMap && typeof remoteMap === "object") {
    Object.entries(remoteMap).forEach(([k, val]) => {
      if (val && typeof val === "object") {
        candidates.push({ ...val, phone: cleanPhone(val.phone || k) });
      }
    });
  }

  Object.entries(localMap).forEach(([k, val]) => {
    if (val && typeof val === "object") {
      candidates.push({ ...val, phone: cleanPhone(val.phone || k) });
    }
  });

  const exact = candidates.find((c) => normalizeName(c.name) === target);
  if (exact) return exact;

  const partial = candidates.find((c) => normalizeName(c.name).includes(target));
  return partial || null;
}

function promptCashierLogin() {
  const entered = prompt("ادخل الرقم السري:");
  if (entered === null) return;
  if (entered.trim() === CASHIER_PIN) {
    document.getElementById("cashierPanel").classList.remove("hidden");
    document.getElementById("toggleCashierBtn").classList.add("hidden");
    document.getElementById("cashierMsg").textContent =
      "تم فتح لوحة الكاشير — أي زيارة تضيفها بتتحفظ وتظهر للعميل فوراً.";
    refreshCashierReport();
  } else {
    alert("الرقم السري غير صحيح!");
  }
}

function logoutCashier() {
  document.getElementById("cashierPanel").classList.add("hidden");
  document.getElementById("toggleCashierBtn").classList.remove("hidden");
}

function renderCard(data, showGeneratedImage = false) {
  const stamps = normalizeStamps(data?.stamps);
  const freeReady = stamps >= MAX_PAID_VISITS;

  document.getElementById("custName").textContent = data?.name || "ضيفنا العزيز";
  document.getElementById("custPhone").textContent = data?.phone || "-";

  const grid = document.getElementById("stampsGrid");
  grid.innerHTML = "";

  for (let i = 1; i <= MAX_PAID_VISITS; i++) {
    const div = document.createElement("div");
    div.className = "stamp" + (i <= stamps ? " active" : "");
    div.textContent = i <= stamps ? "✓ " + i : i;
    grid.appendChild(div);
  }

  const freeDiv = document.createElement("div");
  freeDiv.className = "stamp free";
  freeDiv.textContent = freeReady ? "مجاني!" : "5";
  grid.appendChild(freeDiv);

  const statusEl = document.getElementById("statusText");
  if (freeReady) {
    statusEl.textContent = "مبروك! معاك زيارة خامسة مجانية جاهزة للصرف من كوكتيل الشام.";
  } else {
    const left = Math.max(0, MAX_PAID_VISITS - stamps);
    statusEl.textContent = `معاك ${stamps} من ${MAX_PAID_VISITS} أختام — باقي ${left} للزيارة الـ 5 مجاناً.`;
  }

  if (showGeneratedImage && data?.phone && data.phone !== "-") {
    generateCardImage({
      name: data?.name || "عميل كوكتيل الشام",
      phone: data.phone,
      stamps,
      freeReady
    });
  }
}

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function generateCardImage({ name, phone, stamps, freeReady }) {
  const canvas = document.getElementById("cardCanvas");
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = "#fffaf2";
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = "#d4af37";
  ctx.lineWidth = 10;
  drawRoundRect(ctx, 18, 18, w - 36, h - 36, 28);
  ctx.stroke();

  ctx.fillStyle = "#1b5e20";
  drawRoundRect(ctx, 36, 36, w - 72, 110, 20);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 36px Tahoma, Arial";
  ctx.textAlign = "right";
  ctx.fillText("كوكتيل الشام — كارت الزيارات", w - 65, 92);

  ctx.fillStyle = "#ffe082";
  ctx.font = "bold 20px Tahoma, Arial";
  ctx.fillText("اجمع 4 زيارات واحصل على الـ 5 مجاناً", w - 65, 126);

  ctx.fillStyle = "#4e342e";
  ctx.font = "bold 26px Tahoma, Arial";
  ctx.fillText(`الاسم: ${name}`, w - 60, 195);
  ctx.fillText(`رقم الهاتف: ${phone}`, w - 60, 235);

  const boxWidth = 140;
  const boxHeight = 115;
  const gap = 22;
  const totalWidth = boxWidth * 5 + gap * 4;
  const startX = (w - totalWidth) / 2;
  const startY = 270;

  for (let i = 1; i <= 5; i++) {
    const x = startX + (4 - (i - 1)) * (boxWidth + gap);
    const isFifth = i === 5;
    const isDone = i <= stamps;

    if (isFifth) {
      ctx.fillStyle = freeReady ? "#ef6c00" : "#f59e0b";
    } else if (isDone) {
      ctx.fillStyle = "#1b5e20";
    } else {
      ctx.fillStyle = "#ffffff";
    }

    drawRoundRect(ctx, x, startY, boxWidth, boxHeight, 18);
    ctx.fill();

    ctx.strokeStyle = isFifth ? "#1b5e20" : "#d4af37";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = isFifth || isDone ? "#ffffff" : "#4e342e";
    ctx.textAlign = "center";
    ctx.font = "bold 26px Tahoma, Arial";
    const label = isFifth ? (freeReady ? "مجاني!" : "الـ 5 مجاناً") : isDone ? `✓ ${i}` : `${i}`;
    ctx.fillText(label, x + boxWidth / 2, startY + 66);
  }

  ctx.fillStyle = "#4e342e";
  ctx.textAlign = "center";
  ctx.font = "bold 18px Tahoma, Arial";
  ctx.fillText(
    "الفرع 1: المركزية أمام البنك الأهلي (01035415910)  |  الفرع 2: سافانا دمياط الجديدة (01094563667)",
    w / 2,
    445
  );

  finalizeGeneratedCard();

  const logoImg = new Image();
  logoImg.onload = () => {
    const maxW = 140;
    const maxH = 88;
    const ratio = Math.min(maxW / (logoImg.naturalWidth || 1), maxH / (logoImg.naturalHeight || 1));
    const drawW = (logoImg.naturalWidth || maxW) * ratio;
    const drawH = (logoImg.naturalHeight || maxH) * ratio;
    const drawX = 115 - drawW / 2;
    const drawY = 91 - drawH / 2;

    ctx.drawImage(logoImg, drawX, drawY, drawW, drawH);
    finalizeGeneratedCard();
  };
  logoImg.src = "imges/logo.png";
}

function finalizeGeneratedCard() {
  const canvas = document.getElementById("cardCanvas");
  const imgEl = document.getElementById("generatedCardImg");
  const wrapEl = document.getElementById("generatedCardWrap");

  try {
    latestCardDataUrl = canvas.toDataURL("image/png");
    imgEl.src = latestCardDataUrl;
    wrapEl.classList.remove("hidden");
  } catch (err) {
    wrapEl.classList.remove("hidden");
  }
}

function downloadLoyaltyCardImage() {
  if (!latestCardDataUrl) return alert("استخرج الكارت أولاً");
  const link = document.createElement("a");
  const phone = cleanPhone(lastCustomerData?.phone || document.getElementById("lookupPhone").value) || "card";
  link.download = `cocktail-alsham-${phone}.png`;
  link.href = latestCardDataUrl;
  link.click();
}

async function fetchCustomer(phone) {
  const key = cleanPhone(phone);
  if (!key) return null;
  try {
    const res = await fetch(`${DB_URL}/customers/${key}.json?t=${Date.now()}`, {
      cache: "no-store"
    });
    if (res.ok) {
      const data = await res.json();
      if (data) {
        writeLocalCustomer(key, data);
        return data;
      }
    }
  } catch (err) {
    // الرجوع للنسخة المحلية في حال تعذر الوصول للسيرفر
  }
  return getLocalCustomerByPhone(key);
}

async function fetchAllCustomersMap() {
  try {
    const res = await fetch(`${DB_URL}/customers.json?t=${Date.now()}`, {
      cache: "no-store"
    });
    if (res.ok) {
      const map = await res.json();
      if (map && typeof map === "object") {
        Object.entries(map).forEach(([k, val]) => {
          if (val && typeof val === "object") {
            writeLocalCustomer(cleanPhone(k), val);
          }
        });
        return map;
      }
      if (map === null) {
        return {};
      }
    }
  } catch (err) {
    // تجاهل الخطأ والاعتماد على المحلي
  }
  return readLocalCustomersMap();
}

async function saveCustomer(phone, payload) {
  const key = cleanPhone(phone);
  if (!key) return false;
  writeLocalCustomer(key, payload);
  try {
    const res = await fetch(`${DB_URL}/customers/${key}.json`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    return res.ok;
  } catch (err) {
    return false;
  }
}

async function deleteCustomerFromServer(phone) {
  const key = cleanPhone(phone);
  if (!key) return false;
  removeLocalCustomer(key);
  try {
    const res = await fetch(`${DB_URL}/customers/${key}.json`, {
      method: "DELETE"
    });
    return res.ok;
  } catch (err) {
    return false;
  }
}

async function deleteAllCustomersFromServer() {
  clearAllLocalCustomers();
  try {
    const res = await fetch(`${DB_URL}/customers.json`, {
      method: "DELETE"
    });
    return res.ok;
  } catch (err) {
    return false;
  }
}

/* بناء وتحديث تقرير الكاشير وقائمة الحذف */
function buildMergedCustomersList(remoteMap) {
  const localMap = readLocalCustomersMap();
  const merged = new Map();

  if (remoteMap && typeof remoteMap === "object") {
    Object.entries(remoteMap).forEach(([k, val]) => {
      if (val && typeof val === "object") {
        const key = cleanPhone(val.phone || k);
        if (key) {
          merged.set(key, {
            phone: key,
            name: val.name || "عميل كوكتيل الشام",
            stamps: normalizeStamps(val.stamps),
            freeReady: normalizeStamps(val.stamps) >= MAX_PAID_VISITS,
            freeRedeemedCount: parseInt(val.freeRedeemedCount, 10) || 0,
            updatedAt: val.updatedAt || ""
          });
        }
      }
    });
  }

  Object.entries(localMap).forEach(([k, val]) => {
    if (val && typeof val === "object") {
      const key = cleanPhone(val.phone || k);
      if (!key) return;
      const existing = merged.get(key);
      const localObj = {
        phone: key,
        name: val.name || existing?.name || "عميل كوكتيل الشام",
        stamps: normalizeStamps(val.stamps),
        freeReady: normalizeStamps(val.stamps) >= MAX_PAID_VISITS,
        freeRedeemedCount: Math.max(
          parseInt(val.freeRedeemedCount, 10) || 0,
          existing?.freeRedeemedCount || 0
        ),
        updatedAt: val.updatedAt || existing?.updatedAt || ""
      };
      if (!existing || (localObj.updatedAt && localObj.updatedAt > existing.updatedAt)) {
        merged.set(key, localObj);
      }
    }
  });

  return Array.from(merged.values()).sort((a, b) =>
    (b.updatedAt || "").localeCompare(a.updatedAt || "")
  );
}

function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function populateDeleteDropdown(list) {
  const select = document.getElementById("deleteCustomerSelect");
  if (!select) return;
  const currentVal = select.value;

  select.innerHTML = `<option value="">اختر عميلاً من القائمة أو اكتب رقمه فوق</option>`;
  list.forEach((item) => {
    const opt = document.createElement("option");
    opt.value = item.phone;
    opt.textContent = `${item.name} — ${item.phone} (${item.stamps}/${MAX_PAID_VISITS})`;
    select.appendChild(opt);
  });

  if (currentVal && list.some((i) => i.phone === currentVal)) {
    select.value = currentVal;
  }
}

async function refreshCashierReport() {
  const tbody = document.getElementById("cashierReportBody");
  if (!tbody) return;

  const remoteMap = await fetchAllCustomersMap();
  const list = buildMergedCustomersList(remoteMap);
  latestReportList = list;
  populateDeleteDropdown(list);

  const totalCustomers = list.length;
  const fifthReadyCount = list.filter((c) => c.freeReady).length;
  const totalRedeemedCount = list.reduce(
    (sum, c) => sum + (parseInt(c.freeRedeemedCount, 10) || 0),
    0
  );

  document.getElementById("repTotalCustomers").textContent = totalCustomers;
  document.getElementById("repFifthReady").textContent = fifthReadyCount;
  document.getElementById("repRedeemed").textContent = totalRedeemedCount;

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="report-empty">لا توجد بيانات مسجلة حتى الآن</td></tr>`;
    return;
  }

  tbody.innerHTML = list
    .map((item) => {
      let badgeHtml = `<span class="tag-progress">قيد التجميع</span>`;
      if (item.freeReady) {
        badgeHtml = `<span class="tag-free-ready">وصل للـ 5 مجاناً</span>`;
      } else if (item.freeRedeemedCount > 0) {
        badgeHtml = `<span class="tag-redeemed">أخذ مجاني (${item.freeRedeemedCount})</span>`;
      }

      return `
        <tr>
          <td>${escapeHtml(item.name)}</td>
          <td dir="ltr">${escapeHtml(item.phone)}</td>
          <td>${item.stamps} / ${MAX_PAID_VISITS}</td>
          <td>${badgeHtml}</td>
        </tr>
      `;
    })
    .join("");
}

/* مسح عميل محدد */
async function deleteSelectedOrTypedCustomer() {
  if (isCashierBusy) return;
  const selectVal = document.getElementById("deleteCustomerSelect")?.value || "";
  const typedVal = document.getElementById("cashierPhone")?.value || "";
  const key = cleanPhone(selectVal || typedVal);
  const msg = document.getElementById("cashierMsg");

  if (!key) {
    return alert("اختر عميلاً من القائمة أو اكتب رقمه في خانة الكاشير أولاً");
  }

  const targetItem = latestReportList.find((c) => c.phone === key);
  const labelName = targetItem?.name ? `${targetItem.name} (${key})` : key;
  const okConfirm = confirm(`هل أنت متأكد من مسح تسجيل العميل: ${labelName}؟`);
  if (!okConfirm) return;

  isCashierBusy = true;
  msg.textContent = "جاري مسح تسجيل العميل...";

  try {
    await deleteCustomerFromServer(key);
    if (lastCustomerData && cleanPhone(lastCustomerData.phone) === key) {
      lastCustomerData = null;
      renderCard({ name: "كوكتيل الشام", phone: "-", stamps: 0, freeReady: false }, false);
      document.getElementById("generatedCardWrap").classList.add("hidden");
    }
    if (cleanPhone(document.getElementById("cashierPhone").value) === key) {
      document.getElementById("cashierPhone").value = "";
      document.getElementById("cashierName").value = "";
    }
    msg.textContent = `تم مسح تسجيل العميل ${labelName} بنجاح.`;
    await refreshCashierReport();
  } finally {
    isCashierBusy = false;
  }
}

/* مسح كل التسجيلات */
async function deleteAllCustomersRecords() {
  if (isCashierBusy) return;
  const msg = document.getElementById("cashierMsg");

  const okConfirm = confirm(
    "تنبيه: سيتم مسح جميع تسجيلات العملاء والزيارات بالكامل. يفضّل تصدير التقرير PDF أولاً. هل تريد المتابعة؟"
  );
  if (!okConfirm) return;

  isCashierBusy = true;
  msg.textContent = "جاري مسح جميع التسجيلات...";

  try {
    await deleteAllCustomersFromServer();
    lastCustomerData = null;
    renderCard({ name: "كوكتيل الشام", phone: "-", stamps: 0, freeReady: false }, false);
    document.getElementById("generatedCardWrap").classList.add("hidden");
    msg.textContent = "تم مسح جميع التسجيلات بنجاح.";
    await refreshCashierReport();
  } finally {
    isCashierBusy = false;
  }
}

/* تصدير تقرير الكاشير بصيغة PDF عبر نافذة طباعة منسقة */
function exportCashierReportPDF() {
  if (!latestReportList.length) {
    return alert("لا توجد بيانات لتصدير التقرير PDF");
  }

  const totalCustomers = latestReportList.length;
  const fifthReadyCount = latestReportList.filter((c) => c.freeReady).length;
  const totalRedeemedCount = latestReportList.reduce(
    (sum, c) => sum + (parseInt(c.freeRedeemedCount, 10) || 0),
    0
  );
  const dateStr = new Date().toLocaleString("ar-EG");

  const rowsHtml = latestReportList
    .map((item, idx) => {
      let statusText = "قيد التجميع";
      if (item.freeReady) {
        statusText = "وصل للـ 5 مجاناً";
      } else if (item.freeRedeemedCount > 0) {
        statusText = `أخذ كارت مجاني (${item.freeRedeemedCount})`;
      }
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${escapeHtml(item.name)}</td>
          <td dir="ltr">${escapeHtml(item.phone)}</td>
          <td>${item.stamps} من ${MAX_PAID_VISITS}</td>
          <td>${escapeHtml(statusText)}</td>
        </tr>
      `;
    })
    .join("");

  const printWin = window.open("", "_blank", "width=850,height=650");
  if (!printWin) {
    return alert("يرجى السماح بفتح النوافذ المنبثقة لتصدير ملف PDF");
  }

  printWin.document.open();
  printWin.document.write(`
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8" />
      <title>تقرير كارت الولاء - كوكتيل الشام</title>
      <style>
        body {
          font-family: Tahoma, Arial, sans-serif;
          margin: 24px;
          color: #1f2421;
          background: #ffffff;
        }
        .header {
          border-bottom: 3px solid #1b5e20;
          padding-bottom: 12px;
          margin-bottom: 18px;
          display: flex;
          justify-content: space-between;
          align-items: center;
        }
        .header h1 {
          margin: 0;
          font-size: 22px;
          color: #1b5e20;
        }
        .header small {
          color: #5c6660;
          font-size: 12px;
        }
        .stats {
          display: flex;
          gap: 12px;
          margin-bottom: 18px;
        }
        .stat-box {
          flex: 1;
          border: 1px solid #d4af37;
          background: #fffaf2;
          border-radius: 10px;
          padding: 10px;
          text-align: center;
          font-size: 13px;
        }
        .stat-box strong {
          display: block;
          font-size: 18px;
          color: #ef6c00;
          margin-top: 4px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 13px;
        }
        th, td {
          border: 1px solid #d1d5db;
          padding: 8px 10px;
          text-align: right;
        }
        th {
          background: #1b5e20;
          color: #ffffff;
        }
        tr:nth-child(even) td {
          background: #f9fafb;
        }
        @media print {
          body { margin: 10px; }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <div>
          <h1>كوكتيل الشام — تقرير العملاء والزيارات</h1>
          <small>تاريخ التقرير: ${escapeHtml(dateStr)}</small>
        </div>
        <div><strong>النظام: 4 زيارات + الـ 5 مجاناً</strong></div>
      </div>
      <div class="stats">
        <div class="stat-box">إجمالي العملاء<strong>${totalCustomers}</strong></div>
        <div class="stat-box">وصلوا للـ 5 مجاناً<strong>${fifthReadyCount}</strong></div>
        <div class="stat-box">صرفوا كارت مجاني<strong>${totalRedeemedCount}</strong></div>
      </div>
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>الاسم</th>
            <th>رقم الهاتف</th>
            <th>عدد الزيارات</th>
            <th>حالة الـ 5 المجاني</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <script>
        window.onload = function () {
          window.print();
        };
      <\/script>
    </body>
    </html>
  `);
  printWin.document.close();
}

/* استعلام العميل بالرقم أو بالاسم وربطه ببيانات الكاشير */
async function loadCustomer() {
  const rawPhone = document.getElementById("lookupPhone").value;
  const nameInput = document.getElementById("lookupName").value.trim();
  const key = cleanPhone(rawPhone);

  if (!key && !nameInput) {
    return alert("اكتب رقم هاتفك أو اسمك لاستخراج الكارت");
  }

  let data = null;
  let resolvedKey = key;

  if (key) {
    data = await fetchCustomer(key);
  } else if (nameInput) {
    const allMap = await fetchAllCustomersMap();
    const matched = findCustomerByName(nameInput, allMap);
    if (matched) {
      data = matched;
      resolvedKey = cleanPhone(matched.phone);
      if (resolvedKey) {
        document.getElementById("lookupPhone").value = resolvedKey;
      }
    } else {
      return alert("لم يتم العثور على اسم مسجل بهذا الاسم، اكتب رقم الهاتف لاستخراج الكارت.");
    }
  }

  const currentStamps = normalizeStamps(data?.stamps);
  const resolvedName = nameInput || data?.name || "عميل كوكتيل الشام";
  const finalPhone = resolvedKey || "-";

  const record = {
    phone: finalPhone,
    name: resolvedName,
    stamps: currentStamps,
    freeReady: currentStamps >= MAX_PAID_VISITS,
    freeRedeemedCount: parseInt(data?.freeRedeemedCount, 10) || 0,
    updatedAt: data?.updatedAt || new Date().toISOString()
  };

  if (resolvedKey && !data) {
    await saveCustomer(resolvedKey, record);
  } else if (resolvedKey && nameInput && data?.name !== nameInput) {
    const updatedRecord = { ...data, name: nameInput, phone: resolvedKey };
    await saveCustomer(resolvedKey, updatedRecord);
  }

  lastCustomerData = record;
  renderCard(record, Boolean(resolvedKey));
}

/* إضافة زيارة من الكاشير وحفظها للعميل */
async function addStamp() {
  if (isCashierBusy) return;
  const phone = document.getElementById("cashierPhone").value;
  const nameInput = document.getElementById("cashierName").value.trim();
  const key = cleanPhone(phone);
  const msg = document.getElementById("cashierMsg");
  if (!key) return alert("اكتب رقم هاتف العميل");

  isCashierBusy = true;
  msg.textContent = "جاري تسجيل الزيارة وحفظها...";

  try {
    const fetched = await fetchCustomer(key);
    const localRec = getLocalCustomerByPhone(key);
    const sameAsLast = lastCustomerData && cleanPhone(lastCustomerData.phone) === key;

    const remoteStamps = fetched && typeof fetched.stamps !== "undefined" ? normalizeStamps(fetched.stamps) : 0;
    const localStamps = localRec && typeof localRec.stamps !== "undefined" ? normalizeStamps(localRec.stamps) : 0;
    const lastStamps = sameAsLast ? normalizeStamps(lastCustomerData.stamps) : 0;

    let baseStamps = Math.max(remoteStamps, localStamps, lastStamps);
    if (fetched && Number(fetched.stamps) === 0 && (!localRec || Number(localRec.stamps) === 0) && !sameAsLast) {
      baseStamps = 0;
    }

    const currentName =
      nameInput ||
      fetched?.name ||
      localRec?.name ||
      (sameAsLast ? lastCustomerData.name : "") ||
      "عميل كوكتيل الشام";

    const redeemedCount = Math.max(
      parseInt(fetched?.freeRedeemedCount, 10) || 0,
      parseInt(localRec?.freeRedeemedCount, 10) || 0,
      sameAsLast ? parseInt(lastCustomerData.freeRedeemedCount, 10) || 0 : 0
    );

    if (baseStamps >= MAX_PAID_VISITS) {
      const readyRecord = {
        phone: key,
        name: currentName,
        stamps: MAX_PAID_VISITS,
        freeReady: true,
        freeRedeemedCount: redeemedCount,
        updatedAt: new Date().toISOString()
      };
      lastCustomerData = readyRecord;
      await saveCustomer(key, readyRecord);
      msg.textContent = "العميل عنده زيارة خامسة مجانية جاهزة للصرف بالفعل!";
      renderCard(readyRecord, true);
      await refreshCashierReport();
      return;
    }

    const nextStamps = normalizeStamps(baseStamps + 1);
    const updated = {
      phone: key,
      name: currentName,
      stamps: nextStamps,
      freeReady: nextStamps >= MAX_PAID_VISITS,
      freeRedeemedCount: redeemedCount,
      updatedAt: new Date().toISOString()
    };

    const savedOk = await saveCustomer(key, updated);
    lastCustomerData = updated;
    renderCard(updated, true);

    if (updated.freeReady) {
      msg.textContent = savedOk
        ? "اكتملت 4 زيارات وتم الحفظ على السيرفر! العميل يستحق الزيارة الـ 5 مجاناً."
        : "اكتملت 4 زيارات وتم الحفظ محلياً! العميل يستحق الزيارة الـ 5 مجاناً.";
    } else {
      msg.textContent = savedOk
        ? `تم إضافة زيارة وحفظها على السيرفر. الإجمالي الآن: ${updated.stamps} من ${MAX_PAID_VISITS}.`
        : `تم إضافة زيارة وحفظها محلياً (${updated.stamps} من ${MAX_PAID_VISITS}).`;
    }

    await refreshCashierReport();
  } finally {
    isCashierBusy = false;
  }
}

/* صرف الزيارة الـ 5 المجانية وتسجيل أنه أخذ كارت مجاني */
async function redeemFree() {
  if (isCashierBusy) return;
  const phone = document.getElementById("cashierPhone").value;
  const nameInput = document.getElementById("cashierName").value.trim();
  const key = cleanPhone(phone);
  const msg = document.getElementById("cashierMsg");
  if (!key) return alert("اكتب رقم هاتف العميل");

  isCashierBusy = true;
  msg.textContent = "جاري صرف الزيارة المجانية وتحديث التقرير...";

  try {
    const fetched = await fetchCustomer(key);
    const localRec = getLocalCustomerByPhone(key);
    const prevRedeemed = Math.max(
      parseInt(fetched?.freeRedeemedCount, 10) || 0,
      parseInt(localRec?.freeRedeemedCount, 10) || 0,
      parseInt(lastCustomerData?.freeRedeemedCount, 10) || 0
    );

    const current = {
      phone: key,
      name: nameInput || fetched?.name || localRec?.name || lastCustomerData?.name || "عميل كوكتيل الشام",
      stamps: 0,
      freeReady: false,
      freeRedeemedCount: prevRedeemed + 1,
      updatedAt: new Date().toISOString()
    };

    const savedOk = await saveCustomer(key, current);
    lastCustomerData = current;
    renderCard(current, true);
    msg.textContent = savedOk
      ? "تم صرف الزيارة الـ 5 المجانية وتسجيلها في التقرير وتصفير الكارت لدورة جديدة."
      : "تم صرف الزيارة المجانية وتصفير الكارت محلياً.";
    await refreshCashierReport();
  } finally {
    isCashierBusy = false;
  }
}

/* تصفير كارت العميل */
async function resetCard() {
  if (isCashierBusy) return;
  const phone = document.getElementById("cashierPhone").value;
  const nameInput = document.getElementById("cashierName").value.trim();
  const key = cleanPhone(phone);
  const msg = document.getElementById("cashierMsg");
  if (!key) return alert("اكتب رقم هاتف العميل");

  isCashierBusy = true;
  msg.textContent = "جاري تصفير الكارت...";

  try {
    const fetched = await fetchCustomer(key);
    const localRec = getLocalCustomerByPhone(key);
    const current = {
      phone: key,
      name: nameInput || fetched?.name || localRec?.name || lastCustomerData?.name || "عميل كوكتيل الشام",
      stamps: 0,
      freeReady: false,
      freeRedeemedCount: Math.max(
        parseInt(fetched?.freeRedeemedCount, 10) || 0,
        parseInt(localRec?.freeRedeemedCount, 10) || 0
      ),
      updatedAt: new Date().toISOString()
    };

    const savedOk = await saveCustomer(key, current);
    lastCustomerData = current;
    renderCard(current, true);
    msg.textContent = savedOk ? "تم تصفير الكارت وحفظه بنجاح." : "تم تصفير الكارت محلياً.";
    await refreshCashierReport();
  } finally {
    isCashierBusy = false;
  }
}

function openWhatsApp() {
  const rawPhone = lastCustomerData?.phone || document.getElementById("cashierPhone").value;
  const key = cleanPhone(rawPhone);
  if (!key) return alert("اكتب رقم هاتف العميل أولاً");

  const waPhone = formatEgyptianWhatsApp(key);
  const name =
    lastCustomerData?.name ||
    document.getElementById("cashierName").value.trim() ||
    "ضيفنا العزيز";

  let text = "";
  if (lastCustomerData?.freeReady) {
    text = `أهلاً بيك يا ${name} في كوكتيل الشام 🍹✨\nمبروك! كملت 4 زيارات ومعاك زيارة خامسة مجانية جاهزة ليك في أي فرع من فروعنا:\n- المركزية: أمام البنك الأهلي بجوار حرب\n- سافانا: دمياط الجديدة\nتقدر تتابع وتستخرج صورة كارتك من هنا:\n${SHARE_LINK}`;
  } else {
    const stampsCount = normalizeStamps(lastCustomerData?.stamps);
    const left = Math.max(0, MAX_PAID_VISITS - stampsCount);
    text = `أهلاً بيك يا ${name} في كوكتيل الشام 🍹✨\nمعاك دلوقتي ${stampsCount} من ${MAX_PAID_VISITS} زيارات، وباقي لك ${left} على زيارتك الـ 5 مجاناً.\nتابع واستخرج صورة كارتك من هنا:\n${SHARE_LINK}`;
  }

  window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(text)}`, "_blank");
}

function contactBranchWhatsApp(branchId) {
  const branch = BRANCHES[branchId] || BRANCHES[1];
  const waPhone = formatEgyptianWhatsApp(branch.phone);
  const text = encodeURIComponent(`أهلاً بكوكتيل الشام (${branch.address}) 🍹`);
  window.open(`https://wa.me/${waPhone}?text=${text}`, "_blank");
}

window.addEventListener("DOMContentLoaded", async () => {
  loopExistingGallerySlides();

  setTimeout(() => {
    const splash = document.getElementById("introSplash");
    if (splash) splash.classList.add("hide");
  }, 1400);

  const params = new URLSearchParams(window.location.search);
  const urlPhone = params.get("phone");
  if (urlPhone) {
    document.getElementById("lookupPhone").value = urlPhone;
    await loadCustomer();
  } else {
    renderCard({ name: "كوكتيل الشام", phone: "-", stamps: 0, freeReady: false }, false);
  }
});