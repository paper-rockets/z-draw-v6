import {arrangeItems, iconTileColumns, isDisabled, isPrimary, isShown, itemValue, joinIconRuns, listRows, makeBook, shownItems, words} from '../../../layout-studio/menu-book-runtime.mjs';

type JsonRecord = Record<string, any>;
type MenuBookSourceIndex = {files: string[]};
type CatalogueSourceIndex = {sources: Record<string, string[]>};

const sourceFiles = import.meta.glob('../../../layout-studio/menu-book/**/*.json', {
  eager: true,
  import: 'default',
}) as Record<string, unknown>;

function importedJson<T>(suffix: string): T {
  const match = Object.entries(sourceFiles).find(([path]) => path.endsWith(suffix));
  if (!match) throw new Error(`Menu book source is missing: ${suffix}`);
  return match[1] as T;
}

const menuIndex = importedJson<MenuBookSourceIndex>('/menu-book/index.json');
const catalogueIndex = importedJson<CatalogueSourceIndex>('/menu-book/catalogue-index.json');
const menuFiles = menuIndex.files.map(file => importedJson<JsonRecord>(`/menu-book/${file}`));

export const MENU_BOOK = makeBook(menuFiles);
if (MENU_BOOK.issues.length) {
  throw new Error(`Invalid compiled menu book:\n${MENU_BOOK.issues.join('\n')}`);
}

export const MENU_CATALOGUE: Record<string, JsonRecord[]> = Object.fromEntries(
  Object.entries(catalogueIndex.sources).map(([source, files]) => [
    source,
    files.flatMap(file => importedJson<JsonRecord[]>(`/menu-book/${file}`)),
  ])
);

export {arrangeItems, iconTileColumns, isDisabled, isPrimary, isShown, itemValue, joinIconRuns, listRows, shownItems, words};
