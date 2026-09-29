import { Request, Response, NextFunction } from "express";
import { verifyAuthToken } from "../services/authService.js";

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

export function authMiddleware(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const authHeader = req.headers.authorization;

    const tokenFromHeader = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : undefined;

    const token = tokenFromHeader || req.cookies?.auth_token;

    if (!token) {
      return res.status(401).json({
        success: false,
        error: "Authentication required",
      });
    }

    const payload = verifyAuthToken(token);

    req.userId = payload.userId;

    next();
  } catch {
    return res.status(401).json({
      success: false,
      error: "Invalid or expired authentication token",
    });
  }
}