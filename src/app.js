import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";

import config from "./config/env.js";
import { notFound, errorHandler } from "./middlewares/error.middleware.js";

import customerUserRoutes from "./routes/customer/user.routes.js";
import customerOrderRoutes from "./routes/customer/order.routes.js";
import customerDashboard from "./routes/customer/dashboard.routes.js";
import frontCategoryRoutes from "./routes/front/category.routes.js";
import frontProductRoutes from "./routes/front/product.routes.js";
import frontCartRoutes from "./routes/front/cart.routes.js";
import adminAdminRoutes from "./routes/admin/admin.routes.js";
import adminAuthRoutes from "./routes/admin/auth.routes.js";
import adminDashboardRoutes from "./routes/admin/dashboard.routes.js";
import adminPostRoutes from "./routes/admin/post.routes.js";
import adminPostCategoryRoutes from "./routes/admin/postCategory.routes.js";
import productCategoryRoutes from "./routes/admin/productCategory.routes.js";
import adminProductRoutes from "./routes/admin/product.routes.js";
import adminBannerRoutes from "./routes/admin/banner.routes.js";
import adminStoryRoutes from "./routes/admin/story.routes.js";
import adminOrderRoutes from "./routes/admin/order.routes.js";
import adminCouponRoutes from "./routes/admin/coupon.routes.js";
import paymentRoutes from "./routes/payment.routes.js";
import frontBrandRoutes from "./routes/front/brand.routes.js";
import frontHomeRoutes from "./routes/front/home.routes.js";
import frontPostRoutes from "./routes/front/post.routes.js";
import customerAddressRoutes from "./routes/customer/address.routes.js";
import customerWishlistRoutes from "./routes/customer/wishlist.routes.js";
import customerReviewRoutes from "./routes/customer/review.routes.js";
import customerPostRoutes from "./routes/customer/posts.routes.js";
import { reviewRoutes as adminReviewRoutes, commentRoutes as adminCommentRoutes } from "./routes/admin/moderation.routes.js";

const app = express();

app.set("trust proxy", config.trustProxy);
app.use(helmet());
app.use(cors({ origin: config.corsOrigins.length ? config.corsOrigins : !config.isProd }));
if (!config.isTest) app.use(morgan(config.isProd ? "combined" : "dev"));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

app.get("/", (req, res) => res.send("API is running..."));
app.get("/health", (req, res) => res.json({ success: true, status: "ok" }));

app.use("/api/customer/users", customerUserRoutes);
app.use("/api/customer/orders", customerOrderRoutes);
app.use("/api/customer/dashboard", customerDashboard);
app.use("/api/customer/addresses", customerAddressRoutes);
app.use("/api/customer/wishlist", customerWishlistRoutes);
app.use("/api/customer/reviews", customerReviewRoutes);
app.use("/api/customer/posts", customerPostRoutes);
app.use("/api/front/home", frontHomeRoutes);
app.use("/api/front/brands", frontBrandRoutes);
app.use("/api/front/posts", frontPostRoutes);
app.use("/api/front/categories", frontCategoryRoutes);
app.use("/api/front/products", frontProductRoutes);
app.use("/api/front/cart", frontCartRoutes);
app.use("/api/admin/auth", adminAuthRoutes);
app.use("/api/admin/admins", adminAdminRoutes);
app.use("/api/admin/dashboard", adminDashboardRoutes);
app.use("/api/admin/posts", adminPostRoutes);
app.use("/api/admin/post-categories", adminPostCategoryRoutes);
app.use("/api/admin/product-categories", productCategoryRoutes);
app.use("/api/admin/products", adminProductRoutes);
app.use("/api/admin/banners", adminBannerRoutes);
app.use("/api/admin/stories", adminStoryRoutes);
app.use("/api/admin/orders", adminOrderRoutes);
app.use("/api/admin/coupons", adminCouponRoutes);
app.use("/api/admin/reviews", adminReviewRoutes);
app.use("/api/admin/post-comments", adminCommentRoutes);
app.use("/api/payments", paymentRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
