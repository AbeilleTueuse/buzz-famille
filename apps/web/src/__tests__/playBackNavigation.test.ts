import { describe, expect, it } from 'vitest';
import { resolvePlayBackAction, type PlayBackContext } from '../lib/playBackNavigation';

function makeContext(overrides: Partial<PlayBackContext> = {}): PlayBackContext {
  return {
    showFullscreenTip: false,
    showPauseMenu: false,
    confirmQuit: false,
    showIdentifyScreen: false,
    editingProfile: false,
    isControllerReady: true,
    isRemoteMode: true,
    isHostController: true,
    phase: 'HOME_MENU',
    lobbyStep: 'SELECT_PRESET',
    qrModalOpen: false,
    isSeated: false,
    canGoBackOnRemote: false,
    readyControllersCount: 1,
    ...overrides,
  };
}

describe('resolvePlayBackAction', () => {
  it('closes the fullscreen tip first', () => {
    expect(
      resolvePlayBackAction(
        makeContext({
          showFullscreenTip: true,
          showPauseMenu: true,
          confirmQuit: true,
        }),
      ),
    ).toBe('close_fullscreen_tip');
  });

  it('cancels quit confirmation before closing pause menu', () => {
    expect(resolvePlayBackAction(makeContext({ showPauseMenu: true, confirmQuit: true }))).toBe(
      'cancel_quit_confirm',
    );
    expect(resolvePlayBackAction(makeContext({ showPauseMenu: true, confirmQuit: false }))).toBe(
      'close_pause_menu',
    );
  });

  it('cancels profile editing when already ready, otherwise confirms leave', () => {
    expect(
      resolvePlayBackAction(
        makeContext({
          showIdentifyScreen: true,
          editingProfile: true,
          isControllerReady: true,
        }),
      ),
    ).toBe('cancel_profile_edit');

    expect(
      resolvePlayBackAction(
        makeContext({
          showIdentifyScreen: true,
          editingProfile: false,
          isControllerReady: false,
        }),
      ),
    ).toBe('confirm_leave');
  });

  it('routes host back navigation in menus and confirms leave at root', () => {
    expect(
      resolvePlayBackAction(
        makeContext({
          isHostController: true,
          canGoBackOnRemote: true,
          qrModalOpen: false,
        }),
      ),
    ).toBe('navigate_back');

    expect(
      resolvePlayBackAction(
        makeContext({
          isHostController: true,
          canGoBackOnRemote: false,
        }),
      ),
    ).toBe('confirm_leave');
  });

  it('handles QR modal back navigation depending on ready controller count', () => {
    expect(
      resolvePlayBackAction(
        makeContext({
          isHostController: true,
          qrModalOpen: true,
          canGoBackOnRemote: true,
          readyControllersCount: 1,
        }),
      ),
    ).toBe('navigate_back');

    expect(
      resolvePlayBackAction(
        makeContext({
          isHostController: true,
          qrModalOpen: true,
          canGoBackOnRemote: true,
          readyControllersCount: 0,
        }),
      ),
    ).toBe('confirm_leave');
  });

  it('handles lobby seating rules for host and non-host', () => {
    expect(
      resolvePlayBackAction(
        makeContext({
          phase: 'LOBBY',
          lobbyStep: 'SEATING',
          isHostController: true,
          isSeated: false,
        }),
      ),
    ).toBe('navigate_back');

    expect(
      resolvePlayBackAction(
        makeContext({
          phase: 'LOBBY',
          lobbyStep: 'SEATING',
          isHostController: false,
          isSeated: false,
        }),
      ),
    ).toBe('confirm_leave');

    expect(
      resolvePlayBackAction(
        makeContext({
          phase: 'LOBBY',
          lobbyStep: 'SEATING',
          isHostController: false,
          isSeated: true,
        }),
      ),
    ).toBe('unseat_lobby');

    expect(
      resolvePlayBackAction(
        makeContext({
          phase: 'HOME_MENU',
          isHostController: false,
          isSeated: false,
        }),
      ),
    ).toBe('confirm_leave');
  });

  it('asks confirmation before leaving during active gameplay', () => {
    expect(
      resolvePlayBackAction(
        makeContext({
          isRemoteMode: false,
          phase: 'ANSWERING',
          isSeated: true,
        }),
      ),
    ).toBe('confirm_leave');
  });
});
