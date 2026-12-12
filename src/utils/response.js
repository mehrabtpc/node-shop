export const sendSuccess = (res, { status = 200, message, data } = {}) => {
  const body = { success: true };
  if (message) body.message = message;
  if (data !== undefined) body.data = data;
  return res.status(status).json(body);
};

export const sendPaginated = (res, data, { total, page, limit }) =>
  res.json({ success: true, data, meta: { total, page, limit, pages: Math.ceil(total / limit) } });
