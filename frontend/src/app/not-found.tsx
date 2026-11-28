import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 dark:bg-zinc-950">
      <div className="text-center">
        <h2 className="text-2xl font-semibold">Page not found</h2>
        <Link href="/" className="mt-4 inline-block text-blue-600 hover:underline">
          Go home
        </Link>
      </div>
    </div>
  );
}