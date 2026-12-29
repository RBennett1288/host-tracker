import { redirect } from "next/navigation";

/** Homes used to have a page of their own. Old links and bookmarks go to where each part lives now. */
export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; open?: string }> }) {
  const [{ id }, { tab, open }] = await Promise.all([params, searchParams]);
  const isId = (x?: string) => !!x && /^[0-9a-f-]{36}$/i.test(x);
  if (!isId(id)) redirect("/");
  if (tab === "bookings") redirect(`/bookings?home=${id}${isId(open) ? `&open=${open}` : ""}`);
  if (tab === "clean") redirect(`/cleaning/home/${id}`);
  if (tab === "money") redirect(`/money?home=${id}`);
  if (tab === "house") redirect(`/house?home=${id}`);
  redirect("/");
}
