// Same Milkdown core as editor.js, without the article's CMS, embeds or media uploads.
import { CrepeBuilder } from '@milkdown/crepe/builder'
import { toolbar } from '@milkdown/crepe/feature/toolbar'
import { listItem } from '@milkdown/crepe/feature/list-item'
import { linkTooltip } from '@milkdown/crepe/feature/link-tooltip'
export async function rich(root, defaultValue) {
  const editor = new CrepeBuilder({ root, defaultValue, preserveSource: true })
    .addFeature(listItem)
    .addFeature(toolbar)
    .addFeature(linkTooltip)
  await editor.create()
  return editor
}
