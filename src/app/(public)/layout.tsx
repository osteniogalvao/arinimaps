import TagsMarketing from "@/components/TagsMarketing";
import { tagsMarketingAtivas } from "@/lib/tags-marketing-servidor";

export default async function LayoutSite({children}:{children:React.ReactNode}) {
  const ativas=await tagsMarketingAtivas();
  return <>{children}{ativas.length>0 && <TagsMarketing/>}</>;
}
