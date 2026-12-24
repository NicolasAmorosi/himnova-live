import { api } from "@renderer/lib/api";
import { useLibraryStore } from "@renderer/stores/library.store";
import { offerLibraryUndo } from "./library-undo";

/** The library's «Quitar» and the Delete/Backspace key. Only the grid loses the file: the programs that show it, the
 *  looks drawn over it, PREVIEW and the projector go on with it (owner, 2026-12-22). */
export async function removeAsset(id: number): Promise<void> {
  const library = useLibraryStore.getState();
  const asset = library.byKind[library.activeTab].find((candidate) => candidate.id === id);
  if (!asset) return;
  // At once, so a key held down or pressed twice asks for nothing more.
  library.select(null);
  await api.library.remove(id);
  await library.refresh(asset.kind);
  offerLibraryUndo(asset.name, async () => {
    await api.library.restore(id);
    await library.refresh(asset.kind);
    // Chosen again, as the operator had it, unless they are somewhere else by now.
    const now = useLibraryStore.getState();
    if (now.activeTab === asset.kind && now.activeView[asset.kind] === "recent" && now.selectedId === null) now.select(id);
  });
}
