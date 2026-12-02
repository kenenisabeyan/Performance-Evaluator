export function withAuth(middlewareFn, options) {
  return function wrappedMiddleware(req) {
    return middlewareFn(req);
  };
}
