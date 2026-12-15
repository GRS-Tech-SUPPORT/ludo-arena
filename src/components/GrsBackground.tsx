/**
 * Fond animé aux couleurs GRS : deux lueurs (bleu et orange du logo) qui dérivent lentement
 * derrière l'interface, avec un léger quadrillage de plateau. Purement décoratif, sans effet
 * sur la lisibilité ; figé si l'utilisateur réduit les animations.
 */
export function GrsBackground() {
  return (
    <div aria-hidden className="grs-bg pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div className="grs-blob grs-blob-blue" />
      <div className="grs-blob grs-blob-orange" />
      <div className="grs-blob grs-blob-blue2" />
      <div className="grs-grid" />
    </div>
  );
}
