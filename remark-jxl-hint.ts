import type { RemarkPlugin } from "@astrojs/markdown-remark";
import type { ImageData, Root, RootContent } from "mdast";

type ImageDataWithHtmlProperties = ImageData & {
  hProperties?: Record<string, unknown>;
};

const fallbackText =
  "If you cannot see this image, either your browser does not support the JXL format, or it has been disabled by default. Click here to learn more.";
const fallbackUrl =
  "/blog/2026-03-05-the-rise-fall-and-resurrection-of-jpeg-xl/#how-to-enable-jpeg-xl-in-your-browser";

function addFallbackLinks(parent: Root | Extract<RootContent, { children: unknown }>) {
  const children: RootContent[] = parent.children;

  for (const [index, node] of children.entries()) {
    if (node.type === "image" && node.alt === "jxl hint") {
      const data: ImageDataWithHtmlProperties | undefined = node.data;
      const properties = data?.hProperties;
      const existingClasses: unknown[] = Array.isArray(properties?.className)
        ? properties.className
        : [];

      children[index] = {
        type: "link",
        url: fallbackUrl,
        title: null,
        position: node.position,
        children: [{ ...node, alt: fallbackText }],
        data: {
          ...data,
          hProperties: {
            ...properties,
            className: [...new Set([...existingClasses, "jxl-fallback-link"])],
          },
        },
      };
    } else if ("children" in node) {
      addFallbackLinks(node);
    }
  }
}

const remarkJxlHint: RemarkPlugin<[]> = () => addFallbackLinks;

export default remarkJxlHint;
