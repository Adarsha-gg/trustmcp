/**
 * Lightweight guard for operator-only demo mutations. Local development stays
 * frictionless, but production deployments must set TRUSTMCP_OPERATOR_TOKEN and
 * send it as either `Authorization: Bearer <token>` or `x-operator-token`.
 */
export function requireOperator(req: Request): Response | null {
  const token = process.env.TRUSTMCP_OPERATOR_TOKEN;

  if (!token) {
    if (process.env.NODE_ENV === "production") {
      return Response.json(
        { error: "TRUSTMCP_OPERATOR_TOKEN is required for operator mutations" },
        { status: 503 },
      );
    }
    return null;
  }

  const auth = req.headers.get("authorization");
  const bearer = auth?.match(/^Bearer\s+(.+)$/i)?.[1];
  const provided = bearer ?? req.headers.get("x-operator-token");
  if (provided === token) return null;

  return Response.json({ error: "Operator authorization required" }, { status: 401 });
}
