import SignIn from "./SignIn";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  return <SignIn door={"cleaner" in q ? "cleaner" : "manager" in q ? "manager" : "host"} />;
}
