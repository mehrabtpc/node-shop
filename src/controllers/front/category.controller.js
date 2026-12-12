import Category from "../../models/category.model.js";
import AppError from "../../utils/AppError.js";
import asyncHandler from "../../utils/asyncHandler.js";
import { sendSuccess, sendPaginated } from "../../utils/response.js";
import { listProducts, getDescendantIds, getBreadcrumb, getCategoryTree } from "../../services/catalog.service.js";
import { resolveListFilters } from "./product.controller.js";

export const getCategories = asyncHandler(async (req, res) => {
  if (req.query.tree) return sendSuccess(res, { data: await getCategoryTree() });
  const categories = await Category.find({ status: "active" }).sort({ name: 1 }).select("name slug parent image");
  sendSuccess(res, { data: categories });
});

const findActive = async (slug) => {
  const category = await Category.findOne({ slug, status: "active" });
  if (!category) throw new AppError("دسته‌بندی پیدا نشد", 404);
  return category;
};

export const getCategoryBySlug = asyncHandler(async (req, res) => {
  const category = await findActive(req.params.slug);
  const [children, breadcrumb] = await Promise.all([
    Category.find({ parent: category._id, status: "active" }).sort({ name: 1 }).select("name slug image"),
    getBreadcrumb(category),
  ]);
  sendSuccess(res, { data: { ...category.toObject(), children, breadcrumb } });
});

// Products of a category include those of all its sub-categories; same filters/sorting as /products.
export const getCategoryProducts = asyncHandler(async (req, res) => {
  const category = await findActive(req.params.slug);
  const { brand, ...rest } = req.query;
  const { empty, filters } = await resolveListFilters({ brand, ...rest });
  if (empty) return sendPaginated(res, [], { total: 0, page: req.query.page, limit: req.query.limit });

  const { items, total, page, limit } = await listProducts({ ...filters, categoryIds: await getDescendantIds(category._id) });
  sendPaginated(res, items, { total, page, limit });
});
