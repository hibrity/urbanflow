import type { NextFunction, Request, Response } from "express";
import { verifyJwt } from "./crypto";

declare module "express-serve-static-core" {
  interface Request {
    auth?: { userId: string; role: string; organizationId: string };
  }
}

export function authRequired(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    res.status(401).json({ error: "unauthorized", message: "Envie Authorization: Bearer <JWT>." });
    return;
  }
  const payload = verifyJwt(header.slice(7));
  if (!payload) {
    res.status(401).json({ error: "unauthorized", message: "Token inválido ou expirado." });
    return;
  }
  req.auth = { userId: payload.sub, role: payload.role, organizationId: payload.organizationId };
  next();
}
