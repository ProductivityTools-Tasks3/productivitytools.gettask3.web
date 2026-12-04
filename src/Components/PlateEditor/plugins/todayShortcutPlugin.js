import { createPluginFactory } from "@udecode/plate";
import { Editor, Node, Path, Range, Text, Transforms } from "slate";

const TODAY_TOKEN_LENGTH = 6; // "@today".length
const WORD_CHAR_REGEX = /[a-zA-Z0-9_\u00C0-\u024F]/;
const TODAY_SUFFIX_REGEX = /(?:^|[^a-zA-Z0-9_\u00C0-\u024F])(@today)$/i;

export function formatTodayDate(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}.${month}.${day}`;
}

export const createTodayShortcutPlugin = createPluginFactory({
  key: "todayShortcut",
  withOverrides: (editor) => {
    const { insertText } = editor;
    let isReplacing = false;

    editor.insertText = (text) => {
      insertText(text);

      if (isReplacing || typeof text !== "string" || text.length === 0) {
        return;
      }

      const { selection } = editor;
      if (!selection || !Range.isCollapsed(selection)) {
        return;
      }

      const { anchor } = selection;
      let leafNode;
      try {
        leafNode = Node.get(editor, anchor.path);
      } catch (_e) {
        return;
      }

      if (!Text.isText(leafNode)) {
        return;
      }

      // Support both immediate `@today` completion and mobile/swipe multi-char inserts like `"today "`
      let trailingWhitespaceLength = 0;
      if (text.trim().length > 0) {
        const trailingMatch = text.match(/([ \t]+)$/);
        if (trailingMatch) {
          trailingWhitespaceLength = trailingMatch[1].length;
        }
      }

      const tokenEndOffset = anchor.offset - trailingWhitespaceLength;
      if (tokenEndOffset < TODAY_TOKEN_LENGTH) {
        return;
      }

      const beforeTokenEnd = leafNode.text.slice(0, tokenEndOffset);
      if (!TODAY_SUFFIX_REGEX.test(beforeTokenEnd)) {
        return;
      }

      const tokenStartOffset = tokenEndOffset - TODAY_TOKEN_LENGTH;

      // If `@today` starts at offset 0 of this text leaf, verify the previous character in the same block
      // isn't a word character (e.g., `foo` + formatted `@today`).
      if (tokenStartOffset === 0) {
        const blockEntry = Editor.above(editor, {
          at: anchor.path,
          match: (n) => !Editor.isEditor(n) && Editor.isBlock(editor, n),
        });
        if (blockEntry) {
          const [, blockPath] = blockEntry;
          const tokenStartPoint = { path: anchor.path, offset: 0 };
          if (!Editor.isStart(editor, tokenStartPoint, blockPath)) {
            const prevPoint = Editor.before(editor, tokenStartPoint, { unit: "character" });
            if (prevPoint && Path.isAncestor(blockPath, prevPoint.path)) {
              const prevChar = Editor.string(editor, {
                anchor: prevPoint,
                focus: tokenStartPoint,
              });
              if (WORD_CHAR_REGEX.test(prevChar)) {
                return;
              }
            }
          }
        }
      }

      const formattedDate = formatTodayDate();
      const replaceRange = {
        anchor: { path: anchor.path, offset: tokenStartOffset },
        focus: { path: anchor.path, offset: tokenEndOffset },
      };

      isReplacing = true;
      try {
        Editor.withoutNormalizing(editor, () => {
          Transforms.insertText(editor, formattedDate, { at: replaceRange });
          if (trailingWhitespaceLength > 0) {
            const nextOffset =
              tokenStartOffset + formattedDate.length + trailingWhitespaceLength;
            Transforms.select(editor, {
              anchor: { path: anchor.path, offset: nextOffset },
              focus: { path: anchor.path, offset: nextOffset },
            });
          }
        });
      } finally {
        isReplacing = false;
      }
    };

    return editor;
  },
});
