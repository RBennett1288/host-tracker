import SignIn from "./SignIn";

export default async function Page({ searchParams }: { searchParams: Promise<{ cleaner?: string }> }) {
  return <SignIn cleaner={!!(await searchParams).cleaner} />;
}
