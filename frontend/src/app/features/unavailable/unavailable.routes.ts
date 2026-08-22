import { Routes } from '@angular/router';
import { UnavailablePage } from './unavailable.page';

/**
 * `/unavailable`. **Unguarded**, and that is load-bearing: `destinationFor()`
 * sends an `unreachable` session here, so a guard on this route would ask the
 * same table where to go and be told "here" — a loop. The page reads `state()`
 * itself and forwards once it is anything else.
 */
export const UNAVAILABLE_ROUTES: Routes = [
  {
    path: '',
    component: UnavailablePage,
    title: "We can't reach the server | Tono",
  },
];
