import silver from "./badges/silver.webp";
import gold from "./badges/gold.webp";
import diamond from "./badges/diamond.webp";

const images = { Silver: silver, Gold: gold, Diamond: diamond };

export function MembershipBadge({ name, decorative = false }: { name: keyof typeof images; decorative?: boolean }) {
  return <img className={`verification-badge verification-${name.toLowerCase()}`} src={images[name]} width={22} height={22}
    alt={decorative ? "" : `${name} membership`} title={decorative ? undefined : `${name} paid membership`} draggable={false}/>;
}
