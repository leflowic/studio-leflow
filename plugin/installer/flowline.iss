; Flowline - Windows installer (Inno Setup 6)
; Build: ..\build.ps1  (or: ISCC.exe installer\flowline.iss)
; Installs the VST3 into the standard folder every DAW scans
; (C:\Program Files\Common Files\VST3) and, optionally, the standalone app.

#ifndef BuildDir
  #define BuildDir "C:\lfbuild\plugin\LeFlowLive_artefacts\Release"
#endif
#define AppName "Flowline"
; build.ps1 passes /DAppVersion from CMakeLists.txt (project VERSION); this is the fallback
#ifndef AppVersion
  #define AppVersion "0.7.0"
#endif
#define Publisher "Studio LeFlow"
; admin: the VST3 goes to Common Files. (A screenshot-only preview build may pass /DPrivileges=lowest.)
#ifndef Privileges
  #define Privileges "admin"
#endif
#define Year GetDateTimeString('yyyy', '', '')
; Look: the site's dark theme - anthracite #161718, oak accent, FJ mark, waveform motif.
; The pictures come from art\make-art.py (run it again if the brand changes).

[Setup]
AppId={{6B1F3C2E-4A7D-4E8B-9C55-1F2E3D4C5B6A}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#Publisher}
AppPublisherURL=https://studioleflow.com
AppSupportURL=https://studioleflow.com/kontakt
AppUpdatesURL=https://studioleflow.com/flowline
AppContact=podrska@studioleflow.com
AppCopyright=Copyright (c) {#Year} {#Publisher}
AppComments=Live mix streaming to your clients (VST3)
DefaultDirName={autopf}\Studio LeFlow\Flowline
DefaultGroupName=Studio LeFlow
DisableProgramGroupPage=yes
PrivilegesRequired={#Privileges}
DisableWelcomePage=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\dist
OutputBaseFilename=Flowline-Setup-{#AppVersion}
SetupIconFile=flowline.ico
UninstallDisplayIcon={app}\flowline.ico
UninstallDisplayName={#AppName}
WizardStyle=modern dark hidebevels includetitlebar
WizardBackColor=#161718
WizardImageBackColor=#161718
WizardSmallImageBackColor=none
WizardImageFile=wizard-100.png,wizard-125.png,wizard-150.png,wizard-175.png,wizard-200.png,wizard-250.png
WizardSmallImageFile=wizard-small-100.png,wizard-small-125.png,wizard-small-150.png,wizard-small-175.png,wizard-small-200.png,wizard-small-250.png
WizardImageStretch=yes
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
VersionInfoCompany={#Publisher}
VersionInfoCopyright=Copyright (c) {#Year} {#Publisher}
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}
VersionInfoVersion={#AppVersion}
VersionInfoTextVersion={#AppVersion}
VersionInfoOriginalFileName=Flowline-Setup.exe

[Languages]
Name: "sr"; MessagesFile: "SerbianLatin.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[Messages]
sr.WelcomeLabel2=Instaliraće se [name/ver].%n%nFlowline stoji na master kanalu i šalje vaš miks uživo, u stereu, klijentima koje izaberete. Oni slušaju na telefonu ili laptopu, bez instalacije.%n%nPre nastavka zatvorite DAW.
en.WelcomeLabel2=This will install [name/ver].%n%nFlowline sits on the master bus and streams your mix live, in stereo, to the clients you pick. They listen on a phone or a laptop, nothing to install.%n%nPlease close your DAW before continuing.
sr.FinishedLabel=Flowline je instaliran.%n%nOtvorite DAW, pokrenite pretragu pluginova i stavite Flowline kao poslednji plugin na master kanalu. Prijavite se nalogom sa studioleflow.com.
en.FinishedLabel=Flowline is installed.%n%nOpen your DAW, rescan plugins and put Flowline last on the master bus. Sign in with your studioleflow.com account.

[CustomMessages]
sr.LaunchApp=Pokreni Flowline (samostalna aplikacija)
en.LaunchApp=Launch Flowline (standalone app)
sr.OpenSite=Otvori studioleflow.com/flowline
en.OpenSite=Open studioleflow.com/flowline
sr.CompVst3=VST3 plugin (FL Studio, Cubase i ostali DAW-ovi)
en.CompVst3=VST3 plugin (FL Studio, Cubase and other DAWs)
sr.CompStandalone=Samostalna aplikacija (test bez DAW-a)
en.CompStandalone=Standalone app (test without a DAW)
sr.DawRunning=FL Studio ili Cubase je otvoren. Zatvorite ga pre instalacije, pa kliknite OK. Posle instalacije u DAW-u pokrenite pretragu pluginova.
en.DawRunning=FL Studio or Cubase is running. Close it before installing, then click OK. After installing, rescan plugins in your DAW.

[Components]
Name: "vst3"; Description: "{cm:CompVst3}"; Types: full compact custom; Flags: fixed
Name: "standalone"; Description: "{cm:CompStandalone}"; Types: full

[Files]
Source: "{#BuildDir}\VST3\Flowline.vst3\*"; DestDir: "{commoncf64}\VST3\Flowline.vst3"; Components: vst3; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#BuildDir}\Standalone\Flowline.exe"; DestDir: "{app}"; Components: standalone; Flags: ignoreversion
Source: "Uputstvo.txt"; DestDir: "{app}"; Flags: ignoreversion isreadme
Source: "flowline.ico"; DestDir: "{app}"; Flags: ignoreversion
; folder icon for Flowline.vst3 in Explorer (Steinberg's bundle convention: Plugin.ico + desktop.ini)
Source: "flowline.ico"; DestDir: "{commoncf64}\VST3\Flowline.vst3"; DestName: "Plugin.ico"; Components: vst3; Attribs: hidden; Flags: ignoreversion
Source: "vst3-desktop.ini"; DestDir: "{commoncf64}\VST3\Flowline.vst3"; DestName: "desktop.ini"; Components: vst3; Attribs: hidden system; Flags: ignoreversion

[Dirs]
; desktop.ini only counts on a folder marked read-only or system
Name: "{commoncf64}\VST3\Flowline.vst3"; Attribs: readonly; Components: vst3

[Run]
Filename: "{app}\Flowline.exe"; Description: "{cm:LaunchApp}"; Components: standalone; Flags: postinstall nowait skipifsilent unchecked
Filename: "https://studioleflow.com/flowline"; Description: "{cm:OpenSite}"; Flags: postinstall shellexec nowait skipifsilent unchecked

[Icons]
Name: "{autoprograms}\Studio LeFlow\Flowline"; Filename: "{app}\Flowline.exe"; Components: standalone
Name: "{autoprograms}\Studio LeFlow\Flowline uputstvo"; Filename: "{app}\Uputstvo.txt"

[InstallDelete]
; versions before 0.3.0 were called "LeFlow Live": remove them so the DAW doesn't list the plugin twice
Type: filesandordirs; Name: "{commoncf64}\VST3\LeFlow Live.vst3"
Type: files; Name: "{app}\LeFlow Live.exe"
Type: files; Name: "{autoprograms}\Studio LeFlow\LeFlow Live.lnk"
Type: files; Name: "{autoprograms}\Studio LeFlow\LeFlow Live uputstvo.lnk"

[UninstallDelete]
Type: dirifempty; Name: "{commoncf64}\VST3\Flowline.vst3"

[Code]
function IsRunning(const ExeName: String): Boolean;
var
  ResultCode: Integer;
begin
  // tasklist exits 0 either way; find decides if the exe is in the list
  Result := Exec(ExpandConstant('{cmd}'), '/C tasklist /FI "IMAGENAME eq ' + ExeName + '" | find /I "' + ExeName + '" >NUL',
                 '', SW_HIDE, ewWaitUntilTerminated, ResultCode) and (ResultCode = 0);
end;

function DawRunning(): Boolean;
begin
  Result := IsRunning('FL64.exe') or IsRunning('FL.exe') or IsRunning('Cubase15.exe') or IsRunning('Cubase14.exe')
         or IsRunning('Cubase13.exe') or IsRunning('Cubase12.exe');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  // the DAW keeps the old .vst3 loaded and locked while it runs
  while DawRunning() do
  begin
    if MsgBox(CustomMessage('DawRunning'), mbInformation, MB_OKCANCEL) = IDCANCEL then
    begin
      Result := CustomMessage('DawRunning');
      Exit;
    end;
  end;
end;
