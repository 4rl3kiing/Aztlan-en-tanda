import { LoginForm } from "./login-form";

// Componente de servidor: se renderiza por petición (CSP con nonce) y valida
// `next` antes de pasarlo al formulario.
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { next } = await searchParams;
  return <LoginForm nextParam={typeof next === "string" ? next : ""} />;
}
