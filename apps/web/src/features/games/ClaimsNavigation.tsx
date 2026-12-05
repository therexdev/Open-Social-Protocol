import { Link, useLocation } from "react-router-dom";
import { Icon } from "../../components/Icon";

const tabs = [
  { id: "play", label: "Play", icon: "play" },
  { id: "claims", label: "My claims", icon: "claims" },
  { id: "calls", label: "My calls", icon: "check" },
  { id: "records", label: "Head-to-head", icon: "people" },
] as const;

export function ClaimsNavigation() {
  const location = useLocation();
  const onList = location.pathname === "/games/claims";
  const active = new URLSearchParams(location.search).get("tab") ?? "play";
  return <header className="claims-navigation">
    <Link to="/games" className="claims-nav-action" aria-label="Exit Claims game" title="Exit game"><Icon name="back" size={21}/></Link>
    <nav aria-label="Claims game menu">{tabs.map(tab => <Link key={tab.id}
      to={tab.id === "play" ? "/games/claims" : `/games/claims?tab=${tab.id}`}
      className={onList && active === tab.id ? "active" : undefined}
      aria-current={onList && active === tab.id ? "page" : undefined}>
      <Icon name={tab.icon} size={20}/><span>{tab.label}</span>
    </Link>)}</nav>
    <Link to="/games/claims/new" className="claims-nav-action claims-nav-new" aria-label="Make a Claim" title="Make a Claim" aria-current={location.pathname === "/games/claims/new" ? "page" : undefined}><Icon name="plus" size={22}/></Link>
  </header>;
}
