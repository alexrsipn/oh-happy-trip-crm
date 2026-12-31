import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate, type VersionEvent } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { BottomNotices } from './bottom-notices';
import { NoticeLayout } from './notice-layout';
import { UpdateService } from './update.service';

class FakeSwUpdate {
  isEnabled = true;
  readonly versionUpdates = new Subject<VersionEvent>();
  readonly unrecoverable = new Subject<unknown>();
  checkForUpdate = vi.fn(() => Promise.resolve(true));
}

const READY = {
  type: 'VERSION_READY',
  currentVersion: { hash: 'a' },
  latestVersion: { hash: 'b' },
} as VersionEvent;

describe('versión nueva', () => {
  let sw: FakeSwUpdate;

  beforeEach(() => {
    sw = new FakeSwUpdate();
    TestBed.configureTestingModule({ providers: [{ provide: SwUpdate, useValue: sw }] });
  });

  it('busca una versión al abrir y avisa cuando está lista, sin recargar', async () => {
    const update = TestBed.inject(UpdateService);
    const apply = vi.spyOn(update, 'apply');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
    expect(update.ready()).toBe(false);

    sw.versionUpdates.next({ type: 'VERSION_DETECTED', version: { hash: 'b' } });
    expect(update.ready()).toBe(false);
    sw.versionUpdates.next(READY);
    expect(update.ready()).toBe(true);
    expect(apply).not.toHaveBeenCalled();
  });

  it('un estado irrecuperable también pide actualizar', () => {
    const update = TestBed.inject(UpdateService);
    sw.unrecoverable.next({ type: 'UNRECOVERABLE_STATE', reason: 'x' });
    expect(update.ready()).toBe(true);
  });

  it('sin service worker (ng serve, demo) no busca nada', () => {
    sw.isEnabled = false;
    TestBed.inject(UpdateService).check();
    expect(sw.checkForUpdate).not.toHaveBeenCalled();
  });

  it('al volver a la app busca otra vez', () => {
    const fixture = TestBed.createComponent(BottomNotices);
    fixture.detectChanges();
    sw.checkForUpdate.mockClear();
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    visibility.mockRestore();
    expect(sw.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('el aviso solo sale con sesión y «Actualizar» es lo único que recarga', () => {
    const update = TestBed.inject(UpdateService);
    const apply = vi.spyOn(update, 'apply').mockImplementation(() => undefined);
    const fixture = TestBed.createComponent(BottomNotices);
    const host = fixture.nativeElement as HTMLElement;
    sw.versionUpdates.next(READY);
    fixture.detectChanges();
    expect(host.textContent).not.toContain('Hay una versión nueva');

    TestBed.inject(NoticeLayout).inShell.set(true);
    fixture.detectChanges();
    expect(host.textContent).toContain('Hay una versión nueva');
    host.querySelector<HTMLButtonElement>('.toast button')?.click();
    expect(apply).toHaveBeenCalledTimes(1);
  });
});
