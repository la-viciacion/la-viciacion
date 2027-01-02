// Why a library entry cannot be completed, re-dated or unmarked (the API decides, this only words it).

/** `entry.complete_blocked` -> message for the player, or '' when it can be completed. */
export function blockedReason(entry, currentSeason) {
  switch (entry.complete_blocked) {
    case 'closed_season':
      if (entry.completed) return `Lo completado en la temporada ${entry.season} ya no se puede cambiar.`;
      return `Es de la temporada ${entry.season}: solo se pueden completar juegos de la actual (${currentSeason}).`;
    case 'completed_in_season':
      return 'Ya lo has completado esta temporada en otra plataforma.';
    default:
      return '';
  }
}
