// Same-origin proxy to the auth server. Tokens live in httpOnly cookies; the browser never sees them.
import { auth } from "../../../../lib/auth";

export const { GET, POST, PUT, PATCH, DELETE } = auth.handlers;

