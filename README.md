# Shopik API (Express + MongoDB)

نسخه‌ی ۰.۲ — مرحله ۱ (پایه پروژه) و مرحله ۲ (احراز هویت کامل) به‌همراه تست.

## راه‌اندازی

```bash
npm install
cp .env.example .env        # و مقادیر JWT_*_SECRET را پر کنید
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"   # برای ساخت secret (دو بار)

# ساخت اولین سوپر ادمین (ثبت‌نام عمومی ادمین حذف شده است)
ADMIN_EMAIL=you@example.com ADMIN_PASSWORD='Str0ngPass99' npm run seed:admin

npm run dev     # توسعه
npm start       # اجرا
```

اگر قبلاً در دیتابیس کاربری با نقش `user` داشتید:

```js
db.users.updateMany({ role: "user" }, { $set: { role: "customer" } })
```

## تست

```bash
npm test
```

- به‌صورت پیش‌فرض از `mongodb-memory-server` استفاده می‌شود (بار اول باینری mongod را دانلود می‌کند).
- اگر دانلود در دسترس نیست (فیلتر/تحریم) و روی سیستم `mongod` دارید، یکی از این دو راه:
  - `MONGO_URI_TEST=mongodb://127.0.0.1:27017 npm test` (برای هر فایل تست یک دیتابیس تصادفی می‌سازد و بعد پاک می‌کند)
  - `MONGOMS_SYSTEM_BINARY=/path/to/mongod npm test`

## نقش‌ها

| نقش | توضیح |
|---|---|
| `customer` | مشتری فروشگاه |
| `admin` | ادمین پنل |
| `super_admin` | مدیریت ادمین‌ها (`/api/admin/admins`) + همه دسترسی‌های admin |

## Endpointها

همه‌ی پاسخ‌ها: `{ success, message?, data?, errors? }`

### مشتری — `/api/customer/users`
| متد | مسیر | توضیح |
|---|---|---|
| POST | `/register` | `name, email, password, phone?` → `{ user, accessToken, refreshToken }` |
| POST | `/login` | `email, password` |
| POST | `/refresh` | `refreshToken` → جفت توکن جدید (rotation) |
| POST | `/logout` | `refreshToken` (همان نشست) |
| POST | `/logout-all` 🔒 | خروج از همه دستگاه‌ها |
| GET / PATCH | `/profile` 🔒 | PATCH فقط `name` و `phone` |
| PUT | `/change-password` 🔒 | `currentPassword, newPassword` |
| POST | `/verify-email` | `token` |
| POST | `/resend-verification` 🔒 | |
| POST | `/forgot-password` | `email` (همیشه ۲۰۰) |
| POST | `/reset-password` | `token, password` |

### ادمین — `/api/admin`
- `POST /auth/login`، `POST /auth/refresh`، `POST /auth/logout`، `GET /auth/profile`، `PUT /auth/change-password`
- `/admins` (فقط super_admin): `GET /`، `POST /`، `GET /:id`، `PUT /:id`، `DELETE /:id`
- مسیرهای products / banners / stories هم که قبلاً mount نشده بودند اضافه شدند.

ارسال توکن: `Authorization: Bearer <accessToken>`

## تصمیم‌های امنیتی

- Access token کوتاه (۱۵ دقیقه) + Refresh token (۳۰ روز) که **هش‌شده** در دیتابیس نگه‌داری می‌شود؛ حداکثر ۵ نشست هم‌زمان.
- هر refresh یک‌بارمصرف است (rotation). اگر توکن مصرف‌شده دوباره ارسال شود، فقط همان «خانواده‌ی توکن» باطل می‌شود و دستگاه‌های دیگر کاربر دست‌نخورده می‌مانند.
- تغییر/ریست رمز، `logout-all` و غیرفعال‌سازی توسط ادمین، access tokenهای قبلی را هم فوراً باطل می‌کند (`tokenVersion`).
- قفل موقت حساب بعد از ۵ ورود ناموفق (۱۵ دقیقه) + rate limit روی login/register/forgot.
- پیام خطای یکسان برای «ایمیل نامعتبر» و «رمز اشتباه»؛ `forgot-password` وجود حساب را لو نمی‌دهد.
- ورودی‌ها با zod اعتبارسنجی و فیلدهای اضافه (مثل `role`) حذف می‌شوند؛ مقدارهای شیء مثل `{"$gt": ""}` رد می‌شوند.
- پسورد فقط در مدل هش می‌شود (bcrypt) و هرگز در پاسخ نمی‌آید.
- ادمین نمی‌تواند نقش/وضعیت خودش را تغییر دهد یا خودش را حذف کند و همیشه حداقل یک سوپر ادمین فعال می‌ماند.

## هنوز انجام نشده

- ارسال واقعی ایمیل/پیامک: `src/services/notifier.service.js` فعلاً در dev فقط لاگ می‌کند و در production پیام را ارسال **نمی‌کند**. باید SMTP یا سرویس پیامکی (مثلاً کاوه‌نگار) وصل شود.
- مسیرهای سفارش/سبد خرید قدیمی هنوز اصلاح نشده‌اند (مرحله ۳).
