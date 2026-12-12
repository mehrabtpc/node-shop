import { z } from "zod";

const slug = z.string().trim().min(1).max(200);
const bool = z.enum(["true", "false"]).transform((v) => v === "true");
const page = z.coerce.number().int().min(1).max(10000).default(1);
const limit = (def, max) => z.coerce.number().int().min(1).max(max).default(def);

export const SORTS = ["newest", "oldest", "price_asc", "price_desc", "popular", "rating", "discount"];

export const productListQuery = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    category: slug.optional(),
    brand: slug.optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    inStock: bool.optional(),
    onSale: bool.optional(),
    sort: z.enum(SORTS).default("newest"),
    page,
    limit: limit(12, 48),
  })
  .refine((v) => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice, {
    message: "حداقل قیمت نباید از حداکثر بیشتر باشد",
    path: ["minPrice"],
  });

export const suggestQuery = z.object({ q: z.string().trim().min(2, "حداقل ۲ نویسه وارد کنید").max(100) });
export const pageQuery = z.object({ page, limit: limit(10, 50) });
export const categoriesQuery = z.object({ tree: bool.optional() });
export const postListQuery = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  category: slug.optional(),
  page,
  limit: limit(10, 50),
});
