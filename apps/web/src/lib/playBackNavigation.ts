import type { GamePhase, LobbyStep } from '@buzz/shared';

export type PlayBackAction =
  | 'close_fullscreen_tip'
  | 'cancel_quit_confirm'
  | 'close_pause_menu'
  | 'cancel_profile_edit'
  | 'navigate_back'
  | 'unseat_lobby'
  | 'confirm_leave';

export interface PlayBackContext {
  showFullscreenTip: boolean;
  showPauseMenu: boolean;
  confirmQuit: boolean;
  showIdentifyScreen: boolean;
  editingProfile: boolean;
  isControllerReady: boolean;
  isRemoteMode: boolean;
  isHostController: boolean;
  phase: GamePhase;
  lobbyStep: LobbyStep;
  qrModalOpen: boolean;
  isSeated: boolean;
  canGoBackOnRemote: boolean;
  readyControllersCount: number;
}

export function resolvePlayBackAction(ctx: PlayBackContext): PlayBackAction {
  if (ctx.showFullscreenTip) {
    return 'close_fullscreen_tip';
  }

  if (ctx.showPauseMenu) {
    return ctx.confirmQuit ? 'cancel_quit_confirm' : 'close_pause_menu';
  }

  if (ctx.showIdentifyScreen) {
    return ctx.editingProfile && ctx.isControllerReady ? 'cancel_profile_edit' : 'confirm_leave';
  }

  if (ctx.isRemoteMode) {
    if (ctx.phase === 'LOBBY' && ctx.lobbyStep === 'SEATING' && !ctx.qrModalOpen && !ctx.isSeated) {
      return ctx.isHostController ? 'navigate_back' : 'confirm_leave';
    }

    if (ctx.isHostController) {
      const backDisabled =
        !ctx.canGoBackOnRemote || (ctx.qrModalOpen && ctx.readyControllersCount === 0);
      return backDisabled ? 'confirm_leave' : 'navigate_back';
    }

    return ctx.phase === 'LOBBY' && !ctx.qrModalOpen && ctx.isSeated
      ? 'unseat_lobby'
      : 'confirm_leave';
  }

  return 'confirm_leave';
}
