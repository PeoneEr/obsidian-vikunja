export class Plugin {
  app: any = {};
  manifest: any = {};
  async loadData(): Promise<any> { return {}; }
  async saveData(_data: any): Promise<void> {}
  addStatusBarItem(): HTMLElement {
    return { setText: jest.fn(), addClass: jest.fn(), onclick: null } as unknown as HTMLElement;
  }
  addRibbonIcon(_icon: string, _title: string, _cb: () => void): HTMLElement {
    return {} as HTMLElement;
  }
  registerEvent(_event: any): void {}
  registerInterval(_id: number): number { return _id; }
  addSettingTab(_tab: any): void {}
  addCommand(_cmd: any): void {}
}

export class Modal {
  contentEl: any = { empty: jest.fn(), createEl: jest.fn(), createDiv: jest.fn(), addClass: jest.fn() };
  constructor(public app: any) {}
  open(): void {}
  close(): void {}
}

export class PluginSettingTab {
  containerEl: any = { empty: jest.fn(), createEl: jest.fn(), createDiv: jest.fn() };
  constructor(public app: any, public plugin: any) {}
  display(): void {}
}

export class Setting {
  constructor(_el: any) {}
  setName(_name: string): this { return this; }
  setDesc(_desc: string): this { return this; }
  setHeading(): this { return this; }
  addText(_cb: (t: any) => void): this { return this; }
  addToggle(_cb: (t: any) => void): this { return this; }
  addDropdown(_cb: (d: any) => void): this { return this; }
  addSlider(_cb: (s: any) => void): this { return this; }
  addButton(_cb: (b: any) => void): this { return this; }
}

export class Notice {
  constructor(public message: string) {}
}

export class TFile {
  path = "";
  name = "";
  basename = "";
  extension = "md";
}

export class Editor {}
export class MarkdownFileInfo {}
export class MarkdownView {}

export const Platform = {
  isMobile: false,
  isDesktop: true,
};

export const requestUrl = jest.fn();
