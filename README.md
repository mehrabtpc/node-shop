# Shopik API (Express + MongoDB)

نسخه‌ی ۰.۴ — پایه پروژه، احراز هویت، فروش (سبد، سفارش، موجودی، فاکتور، کد تخفیف، پرداخت آنلاین)، ویترین عمومی و بخش مشتری، به‌همراه تست.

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

### ویترین عمومی — `/api/front` (بدون نیاز به ورود)
| مسیر | توضیح |
|---|---|
| `GET /home` | همه‌ی صفحه اصلی در یک درخواست: بنرها (گروه‌بندی بر اساس position)، استوری‌های فعال، دسته‌های اصلی، جدیدترین/پرفروش‌ترین/تخفیف‌دارها (فقط موجودها)، آخرین نوشته‌ها |
| `GET /products` | `q, category, brand, minPrice, maxPrice, inStock, onSale, sort, page, limit` — `sort`: `newest \| oldest \| price_asc \| price_desc \| popular \| rating \| discount` |
| `GET /products/suggest?q=` | پیشنهاد جستجو (حداکثر ۶ مورد، حداقل ۲ نویسه) |
| `GET /products/:slug` · `/related` · `/reviews` | جزئیات (با `finalPrice`, `inStock`, `stockLeft` وقتی ≤۵) · مشابه · نظرات تأییدشده + خلاصه‌ی امتیاز |
| `GET /categories` | لیست ساده، یا `?tree=true` درخت با `productCount` |
| `GET /categories/:slug` · `/products` | دسته با زیردسته‌ها و breadcrumb · محصولات دسته (شامل زیردسته‌ها، با همه‌ی فیلتر/مرتب‌سازی‌های بالا) |
| `GET /brands` · `/brands/:slug` | برندهای فعال |
| `GET /posts` · `/posts/categories` · `/posts/:id` · `/posts/:id/comments` | وبلاگ: فقط منتشرشده‌ها؛ نویسنده فقط با نام؛ دیدگاه‌های تأییدشده |

نکات: فیلتر قیمت و مرتب‌سازی روی **قیمت نهایی (بعد از تخفیف)** انجام می‌شود؛ موجودی دقیق هرگز عمومی نیست؛ پارامتر نامعتبر (مثل `q[$ne]=x`) → ۴۰۰.

### بخش مشتری — `/api/customer` 🔒 (فقط customer)
| مسیر | توضیح |
|---|---|
| `GET /dashboard` | خلاصه: تعداد سفارش‌ها به تفکیک وضعیت، مجموع خرید (پرداخت‌شده و غیرلغوشده)، ۵ سفارش اخیر، تعداد آدرس/علاقه‌مندی/نظر |
| `/addresses` | CRUD آدرس (حداکثر ۱۰)، `PATCH /:id/default`؛ همیشه دقیقاً یک آدرس پیش‌فرض (با ایندکس یکتا در دیتابیس). در ثبت سفارش به‌جای `shippingAddress` می‌توان `addressId` فرستاد؛ آدرس در سفارش **snapshot** می‌شود |
| `/wishlist` | `GET`، `POST {productId}` (idempotent)، `DELETE /:productId` |
| `/reviews` | `POST {productId, rating 1-5, title?, comment}` فقط برای خریدارانِ سفارش پرداخت‌شده/تحویل‌شده (غیرلغو)؛ یک نظر برای هر محصول؛ `GET` نظرهای من، `PUT`، `DELETE` |
| `/posts/:id/comments` (POST) · `/posts/comments` (GET) · `/posts/comments/:commentId` (DELETE) | دیدگاه روی نوشته‌ها |

نظرها و دیدگاه‌ها ابتدا `pending` هستند و بعد از تأیید ادمین نمایش داده می‌شوند. امتیاز و تعداد نظر محصول فقط از نظرهای `approved` محاسبه و با هر تأیید/رد/ویرایش/حذف دوباره به‌روز می‌شود. ویرایش نظر توسط مشتری، آن را دوباره به `pending` برمی‌گرداند.

### ادمین — مدیریت نظرها
- `/api/admin/reviews` و `/api/admin/post-comments`: `GET /?status=` ، `PATCH /:id/status {status}` ، `DELETE /:id`

### سبد خرید — `/api/front/cart` 🔒 (فقط customer)
| متد | مسیر | توضیح |
|---|---|---|
| GET | `/` | سبد با قیمت لحظه‌ای، موجودی و جمع کل (آیتم‌های ناموجود در جمع نمی‌آیند) |
| POST | `/` | `productId, quantity?` (جمع می‌شود؛ بیش از موجودی → ۴۰۹) |
| PUT | `/:productId` | `quantity` جدید |
| DELETE | `/:productId` · `/` | حذف یک آیتم · خالی کردن |

### سفارش — `/api/customer/orders` 🔒 (فقط customer)
| متد | مسیر | توضیح |
|---|---|---|
| POST | `/quote` | `couponCode?` → اقلام، مشکلات (`problems`) و مجموع‌ها بدون ثبت چیزی |
| POST | `/` | `shippingAddress{address,city,postalCode,phone}, paymentMethod: online\|cash, couponCode?` |
| GET | `/my` · `/my/:id` | سفارش‌های خودم (صفحه‌بندی، `?status=`) · جزئیات + فاکتور + پرداخت‌ها |
| POST | `/my/:id/cancel` | لغو سفارش پرداخت‌نشده |
| POST | `/my/:id/pay` | شروع پرداخت آنلاین → `{ paymentUrl }` (کاربر را به آن هدایت کنید) |

جریان پرداخت آنلاین: `POST /` → `POST /my/:id/pay` → هدایت به `paymentUrl` → درگاه کاربر را به
`GET /api/payments/callback` برمی‌گرداند → سرور تأیید (verify) می‌کند → ریدایرکت به
`CLIENT_URL/payment/result?status=success|failed|refund|error|invalid&order=<id>`.

### ادمین — فروش
- `/api/admin/orders`: `GET /` (فیلتر: `status, paymentMethod, isPaid, refundRequired, user, orderNumber, from, to`)، `GET /:id`، `PATCH /:id/status` با `{status: shipped|delivered|cancelled, reason?}`
- `/api/admin/coupons`: CRUD کد تخفیف (درصدی/مبلغ ثابت، سقف تخفیف، حداقل سفارش، سقف تعداد استفاده، بازه زمانی)

## منطق فروش

- **قیمت همیشه از سرور:** `base_price` و تخفیف محصول (درصدی/ثابت با `discount_until`) در لحظه‌ی خرید محاسبه و در سفارش snapshot می‌شود؛ هر `price/total/status` که کلاینت بفرستد نادیده گرفته می‌شود.
- **موجودی اتمیک:** کم‌کردن موجودی با به‌روزرسانی شرطی انجام می‌شود، پس حتی با خریدهای هم‌زمان هرگز منفی/oversell نمی‌شود. اگر یکی از اقلام کم بیاید، اقلام قبلی برگردانده می‌شوند. (نیازی به replica set/transaction نیست.)
- **سبد «claim» می‌شود:** دوبار کلیک یا درخواست هم‌زمان فقط یک سفارش می‌سازد؛ در خطا، سبد برمی‌گردد.
- **سفارش آنلاین** تا `ORDER_PAYMENT_TTL_MINUTES` موجودی را نگه می‌دارد؛ بعدش job داخل سرور (هر ۵ دقیقه) سفارش را لغو و موجودی/کد تخفیف را برمی‌گرداند. سفارشی که یک session پرداخت زنده دارد منقضی نمی‌شود.
- **پرداخت:** مبلغ verify همیشه از دیتابیس خودمان می‌آید نه از query؛ callback تکراری/هم‌زمان idempotent است؛ اگر درگاه در verify جواب ندهد پرداخت pending می‌ماند و قابل تلاش مجدد است.
- **پول رسیده ولی سفارش لغو/منقضی شده؟** سفارش `refundRequired: true` می‌شود (فیلتر `?refundRequired=true` در پنل ادمین). **خود بازگشت وجه خودکار نیست.**
- لغو سفارش (مشتری: فقط پرداخت‌نشده؛ ادمین: pending/processing) دقیقاً یک‌بار موجودی را برمی‌گرداند.
- سفارش پرداخت در محل (`cash`): بلافاصله `processing`؛ با `delivered` شدن، پرداخت و فاکتور `paid` می‌شود.

### پرداخت — تنظیمات
- `PAYMENT_GATEWAY=fake` برای توسعه: `paymentUrl` به یک صفحه‌ی شبیه‌ساز در خود API می‌رود (`?status=NOK` برای شکست). در production ممنوع است.
- `PAYMENT_GATEWAY=zarinpal` + `ZARINPAL_MERCHANT_ID` (و `ZARINPAL_SANDBOX=true` برای تست). قیمت‌ها پیش‌فرض **تومان** فرض می‌شوند و به ریال ×۱۰ می‌شوند؛ اگر قیمت‌ها ریال هستند `PRICE_UNIT=rial`.
- `API_URL` باید آدرس عمومی همین API باشد (callback به آن برمی‌گردد).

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
- اتصال به زرین‌پال فقط با mock تست شده (شکل درخواست/پاسخ طبق مستندات v4)؛ قبل از production حتماً یک پرداخت واقعی روی sandbox انجام دهید.
- بازگشت وجه (refund) خودکار، سبد مهمان (بدون ورود)، و ایمیل/پیامک وضعیت سفارش.
- جستجوی محصول با regex روی نام/تگ/توضیح کوتاه است (برای پیدا کردن بخشی از کلمه در فارسی)؛ برای کاتالوگ بزرگ (ده‌ها هزار محصول) باید به Atlas Search یا Elasticsearch منتقل شود.
- نوشته‌های وبلاگ هنوز slug ندارند و با `_id` باز می‌شوند؛ برای SEO بهتر است slug به مدل Post اضافه شود.
- گزارش‌های ادمین (فروش روزانه، پرفروش‌ها، کمبود موجودی).
