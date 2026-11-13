"use client";

type Props = {
  title: string;
  description: string;
};

export default function SuperAdminModulePlaceholder({ title, description }: Props) {
  return (
    <div className="rounded-xl border border-line bg-surface p-6">
      <h1 className="text-3xl font-semibold text-ink">{title}</h1>
      <p className="mt-2 text-sm text-ink-2">{description}</p>
    </div>
  );
}

