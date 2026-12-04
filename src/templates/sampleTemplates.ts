import { Milestone, TeamMember, ProjectData } from '../types/milestone';
import { getTodayStr, addDays } from '../engine/dateUtils';

/**
 * Standard practical templates based on real today's date
 */

export function createSoftwareDevTemplate(userName: string): ProjectData {
  const today = getTodayStr();

  const members: TeamMember[] = [
    { name: userName, role: 'Project Lead', color: 'bg-indigo-100 text-indigo-700 border-indigo-200' },
    { name: '이도현', role: 'Tech Lead / Backend', color: 'bg-sky-100 text-sky-700 border-sky-200' },
    { name: '최수아', role: 'Frontend Lead', color: 'bg-violet-100 text-violet-700 border-violet-200' },
    { name: '정민재', role: 'QA Engineer', color: 'bg-amber-100 text-amber-700 border-amber-200' }
  ];

  const milestones: Milestone[] = [
    {
      id: 'M1',
      title: '요구사항 정의 & 와이어프레임 승인',
      owner: userName,
      status: 'on_track',
      phase: 'prototype',
      startDate: today,
      endDate: addDays(today, 6),
      isDiamond: false,
      predecessors: [],
      subtasks: [
        { id: 't1', title: '핵심 유저 시나리오 PRD 확정', done: true },
        { id: 't2', title: 'Figma 와이어프레임 리뷰 및 확정', done: false }
      ],
      blockers: []
    },
    {
      id: 'M2',
      title: 'DB 스키마 & API 아키텍처 설계',
      owner: '이도현',
      status: 'on_track',
      phase: 'prototype',
      startDate: addDays(today, 7),
      endDate: addDays(today, 13),
      isDiamond: false,
      predecessors: ['M1'],
      subtasks: [
        { id: 't3', title: '데이터베이스 스키마 모델링', done: false },
        { id: 't4', title: 'REST / GraphQL 인터페이스 명세', done: false }
      ],
      blockers: []
    },
    {
      id: 'M3',
      title: '핵심 백엔드 API 서비스 구축',
      owner: '이도현',
      status: 'on_track',
      phase: 'alpha',
      startDate: addDays(today, 14),
      endDate: addDays(today, 25),
      isDiamond: false,
      predecessors: ['M2'],
      subtasks: [
        { id: 't5', title: '인증/인가 보안 모듈 구현', done: false },
        { id: 't6', title: '핵심 비즈니스 로직 API 개발', done: false }
      ],
      blockers: []
    },
    {
      id: 'M4',
      title: '프론트엔드 UI 컴포넌트 개발',
      owner: '최수아',
      status: 'on_track',
      phase: 'alpha',
      startDate: addDays(today, 14),
      endDate: addDays(today, 27),
      isDiamond: false,
      predecessors: ['M2'],
      subtasks: [
        { id: 't7', title: '디자인 시스템 컴포넌트 개발', done: false },
        { id: 't8', title: 'API 연동 및 상태 관리 연결', done: false }
      ],
      blockers: []
    },
    {
      id: 'M5',
      title: '통합 테스트 및 QA 검증',
      owner: '정민재',
      status: 'on_track',
      phase: 'beta',
      startDate: addDays(today, 28),
      endDate: addDays(today, 35),
      isDiamond: false,
      predecessors: ['M3', 'M4'],
      subtasks: [
        { id: 't9', title: 'E2E 시나리오 검증 및 결함 보고', done: false },
        { id: 't10', title: 'P0/P1 버그 픽스 및 회귀 테스트', done: false }
      ],
      blockers: []
    },
    {
      id: 'M6',
      title: 'v1.0 프로덕션 정식 출시',
      owner: userName,
      status: 'on_track',
      phase: 'release',
      startDate: addDays(today, 37),
      endDate: addDays(today, 37),
      isDiamond: true,
      predecessors: ['M5'],
      subtasks: [
        { id: 't11', title: '프로덕션 배포 및 모니터링 개시', done: false }
      ],
      blockers: []
    }
  ];

  return {
    id: 'proj-software-' + Date.now(),
    name: '신규 플랫폼 서비스 개발 v1.0',
    description: '기획부터 아키텍처 설계, 풀스택 구현 및 QA 배포까지 표준 애자일 마일스톤',
    targetLaunchDate: addDays(today, 37),
    members,
    milestones,
    settings: {
      calendarMode: 'calendar',
      autoCascade: true
    },
    createdAt: today,
    updatedAt: today
  };
}

export function createMarketingTemplate(userName: string): ProjectData {
  const today = getTodayStr();

  const members: TeamMember[] = [
    { name: userName, role: 'Marketing Lead', color: 'bg-rose-100 text-rose-700 border-rose-200' },
    { name: '박지훈', role: 'Content Creator', color: 'bg-emerald-100 text-emerald-700 border-emerald-200' },
    { name: '한유진', role: 'Performance Ad', color: 'bg-sky-100 text-sky-700 border-sky-200' }
  ];

  const milestones: Milestone[] = [
    {
      id: 'M1',
      title: '타겟 고객 분석 및 캠페인 전략 수립',
      owner: userName,
      status: 'on_track',
      phase: 'prototype',
      startDate: today,
      endDate: addDays(today, 5),
      isDiamond: false,
      predecessors: [],
      subtasks: [
        { id: 't1', title: '경쟁사 벤치마킹 및 포지셔닝', done: true },
        { id: 't2', title: '핵심 캠페인 메시지 확정', done: false }
      ],
      blockers: []
    },
    {
      id: 'M2',
      title: '광고 소재 및 랜딩페이지 제작',
      owner: '박지훈',
      status: 'on_track',
      startDate: addDays(today, 6),
      endDate: addDays(today, 14),
      isDiamond: false,
      predecessors: ['M1'],
      subtasks: [
        { id: 't3', title: '전환 랜딩페이지 카피 & 디자인', done: false },
        { id: 't4', title: 'SNS 카드뉴스 및 숏폼 영상 제작', done: false }
      ],
      blockers: []
    },
    {
      id: 'M3',
      title: '퍼포먼스 광고 집행 및 A/B 테스트',
      owner: '한유진',
      status: 'on_track',
      startDate: addDays(today, 15),
      endDate: addDays(today, 25),
      isDiamond: false,
      predecessors: ['M2'],
      subtasks: [
        { id: 't5', title: '매체별 광고 세팅 및 트래킹 픽셀 검증', done: false },
        { id: 't6', title: '소재별 전환율(CVR) A/B 테스트', done: false }
      ],
      blockers: []
    },
    {
      id: 'M4',
      title: '캠페인 성과 분석 및 리포트 공유',
      owner: userName,
      status: 'on_track',
      startDate: addDays(today, 27),
      endDate: addDays(today, 27),
      isDiamond: true,
      predecessors: ['M3'],
      subtasks: [
        { id: 't7', title: '최종 ROAS 집계 및 인사이트 도출', done: false }
      ],
      blockers: []
    }
  ];

  return {
    id: 'proj-marketing-' + Date.now(),
    name: '2026 그로스 마케팅 캠페인',
    description: '타겟 분석부터 소재 제작, 매체 집행 및 성과 측정까지의 런칭 플랜',
    targetLaunchDate: addDays(today, 27),
    members,
    milestones,
    settings: {
      calendarMode: 'calendar',
      autoCascade: true
    },
    createdAt: today,
    updatedAt: today
  };
}

export function createBlankProject(name: string, targetDate: string, userName: string): ProjectData {
  const today = getTodayStr();
  return {
    id: 'proj-' + Date.now(),
    name: name.trim() || '새 프로젝트',
    description: '',
    targetLaunchDate: targetDate || addDays(today, 30),
    members: [
      { name: userName, role: 'Lead', color: 'bg-indigo-100 text-indigo-700 border-indigo-200' }
    ],
    milestones: [],
    settings: {
      calendarMode: 'calendar',
      autoCascade: true
    },
    createdAt: today,
    updatedAt: today
  };
}
