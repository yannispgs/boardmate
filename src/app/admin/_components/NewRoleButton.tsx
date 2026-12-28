/** Opens the editor on a role that does not exist yet. */
export function NewRoleButton({
  shown,
  onClick,
}: Readonly<{ shown: boolean; onClick: () => void }>) {
  if (!shown) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="self-start rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
    >
      Nouveau rôle
    </button>
  );
}
