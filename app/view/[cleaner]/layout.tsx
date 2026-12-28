import Link from "next/link";
import ViewAs from "@/app/ViewAs";
import { viewedCleaner } from "@/lib/viewAs";

/** The bar that says whose eyes you're looking through. Everything inside is look only:
 *  a switched-off fieldset turns off every button and box, and the database refuses them anyway. */
export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ cleaner: string }> }) {
  const { cleaner } = await viewedCleaner((await params).cleaner);
  return (
    <>
      <header className="vb">
        <div>
          <p role="status"><b>Viewing as {cleaner.name}</b><small>{cleaner.user_id ? "Look only. Nothing you tap changes anything." : "Not joined yet. This is what they'll see when they do."}</small></p>
          <ViewAs on={cleaner.id} />
          <Link href="/" className="vb-x">Exit</Link>
        </div>
      </header>
      <fieldset disabled className="vf" aria-label={`What ${cleaner.name} sees`}>{children}</fieldset>
    </>
  );
}
