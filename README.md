# Pomi — برنامه‌ریز پومودرو، بودجه هفتگی و همگام‌سازی Notion

اپلیکیشن مدیریت تمرکز، مطالعه و پروژه‌ها با تقویم **شمسی (شروع هفته از شنبه)**، بلوک‌های **۲۵ دقیقه‌ای**، ذخیره خودکار هر روز در فایل **Markdown** با نام تاریخ شمسی (`YYYY-MM-DD.md`)، گزارش‌گیری هفتگی از روی فایل‌های ذخیره‌شده، خروجی **اکسل (`.xlsx`)** و همگام‌سازی مستقیم با **Notion**.

---

## ۱. تنظیم فایل محیطی (`.env.sample`)

یک کپی از فایل `.env.sample` با نام `.env` بسازید (یا در محیط **AI Studio** مقادیر را در بخش **Secrets** وارد کنید):

```env
NOTION_INTEGRATION_TOKEN=
NOTION_CLIENT_ID=
NOTION_CLIENT_SECRET=
```

برای اتصال به Notion می‌توانید **یکی** از دو روش زیر را انتخاب کنید:
- **روش اول (پیشنهادی و سریع‌ترین برای استفاده شخصی):** فقط `NOTION_INTEGRATION_TOKEN` را پر کنید.
- **روش دوم (ورود از طریق پنجره OAuth نوشن):** مقادیر `NOTION_CLIENT_ID` و `NOTION_CLIENT_SECRET` را تنظیم کنید.

---

## ۲. راهنمای گام‌به‌گام گرفتن توکن‌های Notion

### روش اول: دریافت `NOTION_INTEGRATION_TOKEN` (ساده‌ترین روش)

این روش برای اتصال حساب شخصی خودتان بسیار سریع است و نیازی به تنظیم OAuth ندارد:

1. وارد صفحه مدیریت Integrationهای Notion شوید:
   [https://www.notion.so/my-integrations](https://www.notion.so/my-integrations)
2. روی دکمه **New integration** (یا `+ Create new integration`) کلیک کنید.
3. یک نام دلخواه (مثلاً `Pomi Pomodoro`) بنویسید، Workspace مورد نظر خود را انتخاب کنید و نوع آن را روی **Internal** بگذارید و ذخیره کنید.
4. در صفحه بازشده، مقدار **Internal Integration Secret** را کپی کنید (معمولاً با `ntn_...` یا `secret_...` شروع می‌شود).
5. **بسیار مهم — دادن دسترسی به صفحه یا دیتابیس در Notion:**
   - وارد برنامه یا سایت Notion شوید و صفحه یا دیتابیسی را که می‌خواهید گزارش‌های روزانه/هفتگی در آن ثبت شوند باز کنید.
   - از گوشه بالا سمت راست صفحه، روی آیکون سه نقطه (`•••`) کلیک کنید.
   - بخش **Connections** (یا **Add connections**) را باز کنید و Integration که ساختید (`Pomi Pomodoro`) را انتخاب و تایید کنید.
   - *(اگر این مرحله را انجام ندهید، اپلیکیشن نمی‌تواند صفحه یا دیتابیس شما را در لیست ببیند.)*
6. توکن کپی‌شده را در متغیر `NOTION_INTEGRATION_TOKEN` (در فایل `.env` یا بخش Secrets) قرار دهید، یا مستقیماً در تب **«فایل‌ها و نوشن»** داخل برنامه وارد کنید.

---

### روش دوم: دریافت `NOTION_CLIENT_ID` و `NOTION_CLIENT_SECRET` (اتصال OAuth)

اگر می‌خواهید از دکمه ورود استاندارد Notion OAuth (پنجره بازشو) استفاده کنید:

1. به آدرس [https://www.notion.so/my-integrations](https://www.notion.so/my-integrations) بروید و یک Integration بسازید (یا Integration قبلی را باز کنید).
2. در تب **Distribution** (یا Configuration)، نوع Integration را از `Internal` به **Public** تغییر دهید.
3. اطلاعات پایه مورد نیاز (نام شرکت/اپلیکیشن، وب‌سایت یا ایمیل پشتیبانی) را وارد کنید.
4. در بخش **Redirect URIs**، دقیقاً این آدرس‌های بازگشت را اضافه و ذخیره کنید:
   - آدرس محیط توسعه:
     `https://ais-dev-gbwpgywfiprzhqzv5nutnu-836450362685.us-east1.run.app/auth/notion/callback`
   - آدرس نسخه اشتراک‌گذاری شده:
     `https://ais-pre-gbwpgywfiprzhqzv5nutnu-836450362685.run.app/auth/notion/callback`
   - *(در صورت اجرای لوکال، `http://localhost:3000/auth/notion/callback` را نیز اضافه کنید.)*
5. پس از ذخیره، به بخش **OAuth** (یا Secrets) در همان صفحه بروید و دو مقدار زیر را کپی کنید:
   - `OAuth client ID` ← در `NOTION_CLIENT_ID` بگذارید
   - `OAuth client secret` ← در `NOTION_CLIENT_SECRET` بگذارید
6. در تب **«فایل‌ها و نوشن»** داخل برنامه، روی **«اتصال با Notion OAuth»** کلیک کنید و در پنجره Notion دسترسی به صفحات یا دیتابیس مورد نظر را تایید کنید.

---

## ۳. اجرای پروژه به‌صورت لوکال

```bash
npm install
cp .env.sample .env
npm run dev
```

برنامه روی پورت `3000` (`http://localhost:3000`) اجرا می‌شود و فایل‌های Markdown روزانه در پوشه `data/daily/` ذخیره می‌شوند.
