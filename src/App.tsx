import React, { useEffect, useState } from 'react';
import { useMilestoneStore, isGanttFullView } from './store/useMilestoneStore';
import { useUpdaterStore } from './store/useUpdaterStore';
import { ProfileSetupScreen } from './components/onboarding/ProfileSetupScreen';
import { ProjectHubScreen } from './components/hub/ProjectHubScreen';
import { TopNavBar } from './components/header/TopNavBar';
import { SimulationBanner } from './components/simulation/SimulationBanner';
import { KpiDashboard } from './components/kpi/KpiDashboard';
import { GanttContainer } from './components/timeline/GanttContainer';
import { KanbanBoard } from './components/kanban/KanbanBoard';
import { MilestoneStage } from './types/milestone';
import { MilestoneDrawer } from './components/drawer/MilestoneDrawer';
import { AddMilestoneModal } from './components/modal/AddMilestoneModal';
import { ProjectSettingsModal } from './components/modal/ProjectSettingsModal';
import { IntegrationsModal } from './components/integrations/IntegrationsModal';
import { UpdateModal } from './components/updater/UpdateModal';
import { GanttConflictModal } from './components/modal/GanttConflictModal';
import { isTauri } from '@tauri-apps/api/core';
import { generateSyncApiToken, getSyncServerStatus, isValidSyncApiToken, startBundledSyncServer } from './services/syncServer';

let serverStartup: Promise<void> | undefined;

function startDefaultServer(): Promise<void> {
  if (!serverStartup) serverStartup = (async () => {
    if (!isTauri()) return;
    const status = await getSyncServerStatus();
    if (!status || status.running || !status.bundledReady) return;
    const store = useMilestoneStore.getState();
    const settings = store.integrationSettings.syncNetwork;
    const url = settings?.serverUrl || store.syncServerUrl;
    const host = new URL(/^wss?:\/\//i.test(url) ? url : `ws://${url}`).hostname;
    const localConnection = ['localhost', '127.0.0.1', '[::1]'].includes(host);
    const configuredToken = localConnection ? settings?.apiToken || '' : localStorage.getItem('hotaru_local_server_token') || '';
    const token = isValidSyncApiToken(configuredToken) ? configuredToken.trim() : generateSyncApiToken();
    if (!localConnection) localStorage.setItem('hotaru_local_server_token', token);
    const started = await startBundledSyncServer(token, settings?.exposeToNetwork ?? false);
    if (started.managedByApp) {
      if (localConnection) store.setSyncServerUrl(url, token);
    }
  })().catch(err => { console.error('내장 Sync & MCP 서버 자동 시작 실패:', err); });
  return serverStartup;
}

export const App: React.FC = () => {
  const { currentView, workspaceView, ganttExpanded, initApp } = useMilestoneStore();
  const isGanttExpanded = isGanttFullView(workspaceView, ganttExpanded);
  const {
    isOpen: isUpdateOpen,
    currentVersion,
    updateInfo,
    checking: isCheckingUpdate,
    installing: isInstallingUpdate,
    progress: updateProgress,
    statusMessage: updateStatusMessage,
    errorMessage: updateErrorMessage,
    initCheck,
    closeModal: closeUpdateModal,
    checkNow,
    installNow
  } = useUpdaterStore();

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalStage, setAddModalStage] = useState<MilestoneStage | undefined>(undefined);

  const openAddModal = (stage?: MilestoneStage) => {
    setAddModalStage(stage);
    setIsAddModalOpen(true);
  };
  const [isProjectSettingsOpen, setIsProjectSettingsOpen] = useState(false);

  useEffect(() => {
    initApp();
    initCheck();
    void startDefaultServer();
  }, [initApp, initCheck]);

  useEffect(() => {
    const preventContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    document.addEventListener('contextmenu', preventContextMenu);
    return () => document.removeEventListener('contextmenu', preventContextMenu);
  }, []);

  const renderMainView = () => {
    if (currentView === 'profile_setup') {
      return <ProfileSetupScreen />;
    }
    if (currentView === 'project_hub') {
      return <ProjectHubScreen />;
    }
    return (
      <div
        className={`${
          workspaceView === 'gantt' ? 'h-screen overflow-hidden' : 'min-h-screen'
        } flex flex-col bg-slate-50 text-slate-900`}
      >
        <TopNavBar
          onOpenAddModal={() => openAddModal()}
          onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
        />
        <SimulationBanner />

        <main
          className={
            isGanttExpanded
              ? 'flex-1 min-h-0 w-full flex flex-col'
              : 'flex-1 min-h-0 max-w-[1800px] w-full mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5'
          }
        >
          {!isGanttExpanded && <KpiDashboard />}
          {workspaceView === 'kanban' ? (
            <KanbanBoard onOpenAddModal={openAddModal} />
          ) : (
            <GanttContainer onOpenAddModal={() => openAddModal()} />
          )}
        </main>

        <MilestoneDrawer />
        <AddMilestoneModal
          isOpen={isAddModalOpen}
          initialStage={addModalStage}
          onClose={() => setIsAddModalOpen(false)}
        />
        <ProjectSettingsModal
          isOpen={isProjectSettingsOpen}
          onClose={() => setIsProjectSettingsOpen(false)}
        />
        <IntegrationsModal />
        <GanttConflictModal />
      </div>
    );
  };

  return (
    <>
      {renderMainView()}
      <UpdateModal
        isOpen={isUpdateOpen}
        onClose={closeUpdateModal}
        currentVersion={currentVersion}
        updateInfo={updateInfo}
        checking={isCheckingUpdate}
        installing={isInstallingUpdate}
        progress={updateProgress}
        statusMessage={updateStatusMessage}
        errorMessage={updateErrorMessage}
        onCheckNow={() => checkNow(false)}
        onInstallNow={installNow}
      />
    </>
  );
};

export default App;
