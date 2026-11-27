import React, { useEffect, useState } from 'react';
import { useMilestoneStore } from './store/useMilestoneStore';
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

export const App: React.FC = () => {
  const { currentView, workspaceView, initApp } = useMilestoneStore();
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
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <TopNavBar
          onOpenAddModal={() => openAddModal()}
          onOpenProjectSettings={() => setIsProjectSettingsOpen(true)}
        />
        <SimulationBanner />

        <main className="flex-1 max-w-[1800px] w-full mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5">
          <KpiDashboard />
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
