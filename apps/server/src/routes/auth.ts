import { Router } from "express";
import type { DataSource } from "typeorm";
import { OrganizationEntity, UserEntity } from "../entities";
import { checkPassword, hashPassword, signJwt } from "../lib/crypto";
import { newId } from "@urbanflow/shared";

export function toAuth(user: UserEntity, org: OrganizationEntity) {
  return {
    token: signJwt({ sub: user.id, email: user.email, role: user.role, organizationId: user.organizationId }),
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    organization: { id: org.id, name: org.name, type: org.type },
  };
}

export function authRouter(ds: DataSource): Router {
  const router = Router();
  const users = ds.getRepository(UserEntity);
  const orgs = ds.getRepository(OrganizationEntity);

  router.post("/register", async (req, res) => {
    const { email, password, name, organizationName, organizationType } = req.body ?? {};
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== "string" || password.length < 8) {
      res.status(400).json({ error: "invalid_input", message: "E-mail válido e senha de 8+ caracteres." });
      return;
    }
    if (await users.findOne({ where: { email } })) {
      res.status(409).json({ error: "email_taken", message: "E-mail já cadastrado." });
      return;
    }
    const org = await orgs.save(
      orgs.create({
        id: newId("org"),
        name: typeof organizationName === "string" && organizationName.trim() ? organizationName.trim() : "Minha Organização",
        type: ["city", "shopping", "delivery", "other"].includes(organizationType) ? organizationType : "other",
      })
    );
    const user = await users.save(
      users.create({
        email,
        name: typeof name === "string" && name.trim() ? name.trim() : email.split("@")[0],
        passwordHash: hashPassword(password),
        role: "admin",
        organizationId: org.id,
      })
    );
    res.status(201).json(toAuth(user, org));
  });

  router.post("/login", async (req, res) => {
    const { email, password } = req.body ?? {};
    const user = typeof email === "string" ? await users.findOne({ where: { email } }) : null;
    if (!user || typeof password !== "string" || !checkPassword(password, user.passwordHash)) {
      res.status(401).json({ error: "invalid_credentials", message: "E-mail ou senha incorretos." });
      return;
    }
    const org = await orgs.findOneByOrFail({ id: user.organizationId });
    res.json(toAuth(user, org));
  });

  return router;
}
