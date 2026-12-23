import type { NextFunction, Request, Response } from "express";
import { verifyJwt } from "./crypto";

declare module "express-serve-static-core" {
  interface Request {
    auth?: { userId: string; role: string; organizationId: string };
  }
}

export function authRequired(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header && typeof req.query.token === "string") {
    req.headers.authorization = `Bearer ${req.query.token}`;
  }
  const header2 = req.headers.authorization;
  if (!header2?.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized", message: "Envie Authorization: Bearer <JWT> (ou ?token= para SSE)." });
    return;
  }
  const payload = verifyJwt(header2.slice(7));
  if (!payload) {
    res.status(401).json({ error: "unauthorized", message: "Token inválido ou expirado." });
    return;
  }
  req.auth = { userId: payload.sub, role: payload.role, organizationId: payload.organizationId };
  next();
}
