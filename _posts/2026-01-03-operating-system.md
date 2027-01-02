---
layout: default
title: "603. operating system"
tags: cs600
use_math: true
---


# Operating System

---
> A digital computer without an [operating system](https://www.youtube.com/watch?v=26QPDBe-NB8) (OS) is just bare metal. The OS is the foundational [systems software](), a program which provides services to other programs rather than directly to users, managing hardware resources so that application software does not have to. Its kernel manages what runs (processes and threads), where it lives in memory (virtual memory and page tables), and what it reads and writes (files, devices, and the uniform file descriptor interface).


<!-- https://pravin-hub-rgb.github.io/BCA/resources/sem2/operating_sys/index.html -->
<!-- https://www.jmeiners.com/lc3-vm/#:lc3.c -->
<!-- https://www.youtube.com/watch?v=ioJkA7Mw2-U -->
<!-- https://www.youtube.com/watch?v=xFMXIgvlgcY -->
<!-- https://youtu.be/eP_P4KOjwhs?si=gOPQIxLH6cQMk8vq -->

<!-- round robin, fifo, ... -->
<!-- If data is large or its size varies, we use heap, and in stack, we just maintain a reference (i.e. pointer) to the value.... The *malloc* function in C internally uses *mmap* to free up a dedicated space and reclaim the OS for reusability. *free* does .... By using linked list, we do not need large amounts of contiguous memory, although this data structure leads to decreased probabilities of cache hits. If our aim is to maintain compactness in our list, what we need is an array list (e.g. an array wrapped in the C struct with relevant metadata) -->

## I

---

### **1.1. History**

<p style="margin-bottom: 12px;"> </p>

The earliest generation of electronic computers (1940s-50s), such as the ENIAC, were programmed manually in pure machine code by rewiring circuits or feeding in [punched cards](). Programs ran in isolation, required laborious setup, and left machines idle between jobs. The concept of an OS emerged in the 1950s with <!-- the introduction of --> [batch processing systems](), where a human operator stacked homogeneous decks, then mounted the tapes and translators <!-- period term for any program turning source into machine code (assemblers, compilers); on the IBM 704, the SAP assembler or the Fortran compiler --> only once per batch. <!-- rather than once per job --> In particular, GM-NAA I/O on the IBM 704 <!-- developed by General Motors (GM) --> carried the software ancestor of the kernel, a resident monitor that took over the sequencing between jobs, reading each deck, running it, and loading the next unattended.

[Control cards]() lay between the jobs of a deck and told the monitor which translator to invoke, where the program ended or its data began, and what to load next when a run finished or crashed. That is, each deck owned the whole machine until it completed. Under successors, such as the SHARE Operating System (SOS) and IBSYS, the control card evolved into IBM's [Job Control Language]() (JCL, formalised with OS/360 in 1964). The Unix [shell script]() is its final form yet all three are [command languages](), stating the programs to run and their order, which become the command line once typed at a terminal. Still, none of them abstracted the program into a process. <!-- vs PL: a PL composes expressions inside a program, a command language composes whole programs -->

The process abstraction began in the 1960s with [multiprogramming](), where several programs resided in memory and turned a program's I/O wait into another's CPU time, and the switching obliges the OS to save and restore each program's execution state. The [time-sharing systems]() (TSS) extended it to interactive users at terminals. For instance, [Multics](), a joint project of AT&T Bell Labs, GE, and MIT, folded memory and files into one paged virtual address space with its single-level store. <!-- a pioneering TSS; to support a robust, multi-user computing environment --> That ambition bred complexity, and researchers at Bell Labs distilled the ideas into [Unix]() in 1969, keeping a per-process address space and a single file interface for all I/O. <!-- This newer and simpler OS incorporated a modular kernel, hardware abstraction, and multi-user support, and these principles remain central to modern operating system design. -->

Personal computing in the 1980s retraced the climb from resident monitor to multiprogramming. [MS-DOS]() (1981) began at the bottom as a single-tasking monitor on the MMU-less Intel 8088. [Windows]() then re-ascended through cooperative (1985) and later preemptive (1993) multitasking once the 386’s protected mode restored memory protection. The control interface took its next step in the same era, from [command-line interfaces]() (CLI) to [graphical user interfaces]() (GUI), <!-- to open computing to non-technical users --> and Apple’s System Software (1984, i.e. became [macOS]() in 2001) on the Macintosh popularised the GUI. A GUI program idles in a message loop until the window system dispatches a keystroke or click.

{% comment %}
Four "multi-" terms, two layers. The first pair is what the OS does with a
scarce CPU, the second what an application does with plentiful cores.

                    cores  unit          the distinguishing move        where
  multiprogramming    1    2 processes   switches when one BLOCKS       here
                                         on I/O (keep the CPU busy)
  multitasking        1    2 processes   switches when the task YIELDS  here
                                         (cooperative) or on a timer
                                         quantum (preemptive)
  multithreading      2    1 process,    threads SHARE one address      §604#2.2
                           2 threads     space, run on both cores
  multiprocessing     2    2 processes   ISOLATED address spaces,       §604#2.1
                           (1 thread ea.) run on both cores

Top pair: same picture (one core, two processes), different trigger — a blocking call vs the task's own yield or the timer interrupt.
Bottom pair: same picture (two cores, work in parallel), different sharing — one address space vs two.

Two cores is how the bottom pair is drawn, not a precondition: multithreading
on one core still overlaps I/O, it just gains no parallelism.
{% endcomment %}

[Linux]() (1991) later arrived as a free Unix-like alternative and spread across servers, mobiles, and embedded systems. In fact, decades of research settled on the three abstractions shielding programs from hardware, i) process: a running program with an isolated execution environment; ii) virtual memory: an illusion of contiguous address space decoupled from physical memory; and also iii) file descriptor: a uniform read/write interface over every I/O endpoint<!-- e.g. regular files, devices, sockets, pipes -->. <!-- Because they decouple programs from specific hardware, the same source code compiles and runs on any machine the OS supports (portability). --> Each of the three virtualises one scarce resource, as the process multiplexes CPU time via the timer interrupt, virtual memory multiplexes RAM via the MMU, and the file descriptor multiplexes devices via their drivers.

{%comment%}
Programs need hardware resources but cannot touch hardware directly.
The OS provides three abstractions as safe, uniform request interfaces:

| Resource | What the program wants | Abstraction | How the kernel fulfils it | Data structure | §  |
|----------|----------------------|-------------|--------------------------|----------------|-----|
| CPU | execution time | Process (+ threads) | schedules threads onto cores | task_struct | 3.1 |
| Memory | RAM | Virtual memory (pages) | maps virtual pages to physical frames | mm_struct | 3.2 |
| Everything else  (i.e. IO Devices) | disk, network, GPU, pipes, ... | File descriptor (fd) | dispatches read/write to the right driver | files_struct | 3.3 |

"File" in Unix means any I/O endpoint exposed through a file descriptor:
  - Regular files: data on disk (.txt, .csv, .py)
  - Directories: map names to inodes
  - Device files: hardware as /dev/* (e.g. /dev/sda, /dev/nvidia0)
  - Sockets: network connections (TCP/UDP)
  - Pipes: byte streams between processes (ls | grep foo)
  - Pseudo-files: /proc/cpuinfo, /sys/ (live kernel state, not on disk)
All accessed through the same open()/read()/write()/close() interface.
{%endcomment%}

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/os-evolution.jpg" width="400"> <a href="https://osm.hpi.de/origins/2017/" target="_blank" style="position: absolute; top: 40px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Years 1955 to 2003 run down the axis, IBM's mainframe lines on the left, Unix in the middle, DEC and Windows on the right.</div> </div>
<!-- - <iframe width="500" height="300" src="https://www.youtube.com/embed/tc4ROCJYbm0?si=lv-t2ZqX56CZWqMJ" title="YouTube video player" frameborder="0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe> -->

### **1.2. Unix**

<p style="margin-bottom: 12px;"> </p>

Ken Thompson and Dennis Ritchie (Turing Award, 1983) favoured minimality against Multics's generality. Unix, begun on a spare [PDP-7](), hence kept its kernel compact, a [hierarchical file system]() and a minimal API, and left everything else to user space. For ease of writing over assembly, Thompson had tried Fortran and then B, but both lacked types and fitted the PDP-11's bytes badly. Ritchie therefore built the [C]() language in 1972 and the kernel was rewritten in it. Consequently, Unix became the first portable OS, where every OS before it had belonged to the machine whose assembly it was written in. A kernel in C instead recompiles <span style="color: red;">for any machine a C compiler targets</span> (§602).<!-- portability was found only with the 1977 port to an Interdata 8/32 --> <!-- The design decisions that followed shaped the three abstractions (process, virtual memory, file). -->

Similarly, a program before Unix was coupled to its devices, as each device class (e.g. card reader, line printer) demanded its own I/O instructions and access methods<!-- e.g. IBM OS/360 had QSAM for sequential, BSAM for block-level, ISAM for indexed — all with different assembly macros and JCL parameters; C did not exist yet -->. Unix admitted under the single term [file]() any stream of bytes, whether backed by a disk file, a device<span style="color: red;"> (e.g. */dev/nvidia0*)</span>, a pipe, or a socket (§605#2.2). The kernel unified their I/O behind *read()*/*write()*/*close()*, the content of "[everything is a file]()", <span style="color: red;">whereby a program reaches each via a file descriptor, an integer that behaves the same whether *open()*, *pipe()*, or *socket()* issued it.</span> The shell starts each child with fd 0, 1, and 2 bound to stdin, stdout, and stderr, rebinding them to redirect.

On top of this uniform interface, Unix added i) [fork-exec-wait](): the process model; ii) [pipes]() (1973, McIlroy): a process's output wired into other’s input; and iii) [signals](): events delivered to a process (i.e. synchronous for own faults, asynchronous otherwise). These primitives, combined with plain-text configuration, made the environment composable and scriptable<span style="color: red;">, so [filters]() (e.g. *grep*, *wc*) chain into pipelines beyond any one</span>. <span style="color: red;">McIlroy distilled the Unix philosophy: "do one thing well, and work with other programs". These primitives surface in the shell, which forks and waits for a command, pipes it into the next, and routes the Ctrl-C hardware interrupt to a process as a signal.</span>

<!--
"Everything is a file" — why it matters

Before Unix (1960s), every device class required its own I/O instructions and access methods.
C did not exist yet — programs were written in assembly, Fortran, or COBOL.
On IBM OS/360, for example:
  sequential tape/disk → QSAM (queued sequential access method)
  block-level I/O      → BSAM (basic sequential access method)
  indexed records      → ISAM (indexed sequential access method)
Each had different assembly macros, supervisor calls (SVCs), and JCL parameters.
Programs were tightly coupled to specific device classes.

Thompson & Ritchie’s insight: make every I/O source a stream of bytes behind one interface.
The file descriptor (fd) is just a number the kernel returns when you open something:

  int fd1 = open("/home/ken/notes.txt", O_RDONLY);  // regular file → fd 3
  int fd2 = open("/dev/tty", O_RDWR);               // terminal     → fd 4
  int fd3 = open("/dev/lp0", O_WRONLY);             // printer      → fd 5

  read(fd1, buf, 100);   // read from file
  read(fd2, buf, 100);   // read from keyboard — same function

The program doesn’t know or care what it’s talking to.

Before Unix:
  Program A (disk)     → disk-specific code
  Program B (tape)     → tape-specific code
  Program C (terminal) → terminal-specific code

With Unix:
  Program A (fd)       → works with everything

This enabled pipes (|):
  1. kernel creates a pipe (a temporary "file" in memory)
  2. cat’s stdout (fd 1) → pipe’s write end
  3. wc’s stdin  (fd 0) → pipe’s read end
  4. neither program knows — cat writes bytes, wc reads bytes

Every process starts with three fds:
  fd 0 = stdin,  fd 1 = stdout,  fd 2 = stderr
Shell redirection just swaps which "file" fd 0/1/2 point to before exec().
The program itself has no redirection code.

Devices as files (/dev/):
  /dev/null    → black hole        /dev/zero   → infinite zeros
  /dev/random  → random bytes      /dev/sda    → raw disk access

  dd if=/dev/sda of=/dev/sdb       — clone a drive with a file copy tool
  head -c 16 /dev/random | base64  — generate a password
  ./noisy > /dev/null              — silence output

No "disk cloning API" or "random number API" needed. Just read and write.

Linux extended the idea with /proc and /sys:
  cat /proc/cpuinfo                              — CPU info, just a file
  echo 1 > /proc/sys/net/ipv4/ip_forward         — change kernel settings
  cat /sys/class/power_supply/BAT0/capacity       — battery percentage
(/proc originated in 8th Edition Unix 1984 and Plan 9, not a Linux invention.)

Contrast — Windows uses specialised interfaces:
  Files     → CreateFile/ReadFile    Registry → RegOpenKey/RegSetValue
  Processes → OpenProcess            Network  → Winsock
  Devices   → DeviceIoControl        Services → OpenService
Each is a separate system. Tools don’t compose naturally.

Why the abstraction endures:
  1. Simplicity     — one interface, not dozens
  2. Composability  — small tools chain via pipes
  3. Orthogonality  — programs ignore I/O details; the kernel handles routing
  4. Fewer bugs     — one well-tested read/write path instead of many special-purpose ones

grep (1973) still works in a 2026 pipeline because the interface never changed.
-->

Unix first reached universities as source code for a nominal fee given a 1956 antitrust consent decree kept AT&T to telephony. There this source was extended into the [Berkeley software distribution]() (BSD, 1978), a full OS that shipped the first TCP/IP stack (1983), whose line includes FreeBSD and Apple’s Darwin. Bell Labs itself went on to Plan 9 (1980s), which pushed "everything is a file" to all resources (e.g. processes) and inspired Linux’s */proc* and */sys*. Once divested in 1984, AT&T sold Unix commercially and vendors forked it into SunOS, HP-UX, and AIX, whereupon the IEEE's [Portable Operating System Interface]() (POSIX, 1988) froze the shared API as a portable contract. <!-- code against the spec runs on any compliant kernel (Linux, macOS, the BSDs), vendors competing on implementation beneath the contract -->

<!-- - <div style="position: relative; display: inline-block;"> <img src="../assets/blog/_parked/603/unix_block.gif" width="450"> <a href="http://unixbyrahul.50webs.com/unix2.html" target="_blank" style="position: absolute; bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> -->

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/unix-like.png" width="400"> <a href="https://en.wikipedia.org/wiki/Unix-like" target="_blank" style="position: absolute; bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Dotted lines mark descent by design, not by code.</div> </div>


### **1.3. Linux**

<p style="margin-bottom: 12px;"> </p>

Unix's interface was public but AT&T's Version 7 licence (1979) barred the source from teaching. In response, Andrew Tanenbaum wrote [MINIX]() (1987) to the Version 7 interface, a miniature Unix for teaching under an academic licence. Likewise, Linus Torvalds wrote Linux to the POSIX standard instead, a free Unix-like kernel for the Intel 80386, which became his master's thesis [Linux: A Portable Operating System (1997)](). Torvalds licensed the kernel under the GPL (1992), paired it with the GNU user space (e.g. gcc, glibc, coreutils: _ls_, _cp_, etc) to form a complete OS, and many contributors have maintained it since, for whom he wrote [git]() (2005), the standard for version controls. 

Linux prevailed by licence and timing. On licence, it implemented POSIX independently of the AT&T codebase, compliant programs ran unaltered. On timing, the growth of the Web put servers on cheap x86 PCs (§605#3.2), a market vendor Unix on RISC hosts could not serve, and BSD lay under the USL v. BSDi lawsuit (1992) until 4.4BSD-Lite (1994) shipped free of AT&T source. The open development model carried Linux past vendor Unix there by the early 2000s. <!-- trim: and broad hardware support --> Three decades on, it underlies Android phones, most cloud servers (e.g. EC2), <!-- an EC2 instance defaults to a Linux image atop a KVM-derived hypervisor --> and large-scale ML, whose stacks presume Linux containers (e.g. SageMaker, vLLM) as CUDA's driver stack and K8s target Linux first.

Three axes mark the architecture. i) a [monolithic kernel](): the scheduler, memory manager, file systems, and drivers run in one privileged binary, yet [loadable kernel modules]() (LKMs) add drivers at runtime and one generic image derives any devices presented; ii) asymmetric stability: the maxim "never break userspace" keeps decades-old binaries running, while in-kernel interfaces promise nothing and drivers are kept in-tree to track it (i.e. [torvalds/linux](https://github.com/torvalds/linux)); and iii) portable C: the tree builds beyond x86 for ARM, RISC-V, and twenty other ISAs. Linux outlived microkernel rivals on the server (i.e. not the desktop) despite Tanenbaum's 1992 argument that monolithic were obsolete.

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/linux_kernel.webp" width="325" height="240"> <a href="https://examradar.com/linux-architecture-linux-kernel-structure/" target="_blank" style="position: absolute; top: 4px; left: 12px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Syscalls enter from above, interrupts from below.</div> </div>

A [Linux distribution]() (Linux distro) bundles the kernel with a curated user space, including the utilities <!-- POSIX's own term: ls, cp, grep from coreutils; mount from util-linux --> and shell, libraries, configuration defaults, and package manager <!-- others: pacman (Arch), apk (Alpine — the one you meet in slim Docker images); Homebrew is macOS's de facto one, user-space and third-party since no distro defines it --> that turn a bare kernel into a bootable, usable system. The kernel alone starts PID 1 and stops concerning itself with what runs above. Everything a user touches, from the shell to the [init system]() running as that PID 1, is hence the distribution's choice rather than Linux's. Most install [systemd]() yet slim distros (e.g. Alpine) choose lighter inits. Early distros such as Slackware (1993), [Debian]() (1993), and Red Hat Linux (1995) laid the groundwork. Every major distro today descends from one of these lines. <!-- trim: "provide usable environments tailored to various audiences, from desktop users and system administrators to developers, embedded engineers, and cloud providers" -->

Since all distros share the kernel's syscall ABI (§602#3.1) and honour POSIX and the FHS, the differences among distributions run shallow<span style="color: red;">, and user space is where they diverge. Specifically, a binary built on one distro may not find its libraries on another, as each ships its own glibc and library versions.</span> Meta-tools (e.g. snap, flatpak) bundle an application's dependencies and lean on the kernel alone. <!-- trim: "the choice of distribution often reflects the target use case, administrative preferences, or hardware constraints, rather than incompatibilities in the underlying Linux system" --> <span style="color: red;">Two things tell distributions apart, i) [package manager](): Debian, for example, ships each program and library (the kernel included) as a .deb that [apt]() installs; and ii) release policy: Debian releases about every two years, once its testing pool is judged stable.</span> <!-- a conservatism that made it the base others build on --> 

[Ubuntu]() (2004, Canonical) rebuilds from Debian on a fixed cadence, where a release arrives every six months and a [long-term support]() (LTS) release every two years (22.04 is April 2022, an LTS). Its LTS wins where certification matters. For instance, vendor stacks (e.g. nvidia/cuda with the pytorch images atop it), CI runners (e.g. GitHub Actions' ubuntu-latest), and cloud images (e.g. EC2's Amazon Machine Images) all ride it, while Debian still bases the official language and database images (e.g. python, postgres). Either way a distro arrives as a Docker base image and runs on any host, and Docker Desktop supplies a hidden Linux VM on macOS and Windows (§607#2.2). <!-- The Red Hat line (RHEL, CentOS, AlmaLinux) makes the same trade with .rpm and dnf for certified enterprise support, while Arch abandons versioned releases for a rolling model. -->

{% comment %}
FROM chains of two familiar images — every base bottoms out at a userland tarball, never a kernel.

python:3.12 (official, simplified):
  FROM buildpack-deps:bookworm        # Debian + gcc, make, headers — enough to compile CPython
  RUN wget .../Python-3.12.x.tar.xz && ./configure && make && make install
  CMD ["python3"]

  chain beneath:
  buildpack-deps:bookworm → bookworm-scm (+git) → bookworm-curl (+curl, certs)
  → debian:bookworm                   # the distro userland
  → FROM scratch                      # empty — the chain's floor
    ADD rootfs.tar.xz /               # Debian's userland as plain files, no kernel

pytorch/pytorch (runtime, simplified):
  FROM nvidia/cuda:12.4.1-cudnn-runtime-ubuntu22.04   # vendor-certified base
  RUN apt-get install -y python3 ... && pip install torch torchvision

  chain beneath:
  nvidia/cuda:...-ubuntu22.04 → ubuntu:22.04 → scratch + ADD ubuntu-jammy-...-root.tar.gz /

Note what is absent: no kernel, no GPU driver — the driver stays on the host; the image carries
only CUDA user-space libraries. The userland-only rule holds even for GPUs.
{% endcomment %}

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/linux-distro.png" width="375"> <a href="https://cognitivewaves.wordpress.com/linux-distributions/" target="_blank" style="position: absolute; bottom: 50px; left: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">SLS (1992), the first full distro, survives only through Slackware.</div> </div>


## II

---

{% comment %}
Application developer + libc (user space)
│
│  // C source — open() and read() are libc wrappers
│  \#include <fcntl.h>
│  int fd = open("data.csv", O_RDONLY);
│  read(fd, buf, 4096);
│  close(fd);
│
│  // compiler (gcc/clang) generates:
│  mov rax, 2          // syscall number for open
│  mov rdi, <addr>     // pointer to "data.csv"
│  mov rsi, 0          // O_RDONLY
│  syscall              // trap to kernel
│  // kernel returns fd in rax
│
├─────────────────────────────────────────────────────
│  Kernel (Linux)
│
│  sys_open():
│    vfs_open()
│      → resolve path "data.csv" to inode
│      → allocate fd table entry
│      → return int fd to user space
│
│  sys_read(fd, buf, 4096):
│    vfs_read()
│      → check page cache (hit? return from RAM)
│      → miss? dispatch to filesystem
│
├─────────────────────────────────────────────────────
│  Device driver (.ko)
│
│  ext4_read():
│    → compute block number from inode
│    → submit I/O request to block layer
│    → block layer programs DMA controller
│    → returns; hardware will interrupt when done
│
├─────────────────────────────────────────────────────
│  Hardware (SSD)
│
│  NVMe controller:
│    → reads submission queue entry
│    → fetches blocks from NAND flash
│    → DMA writes data to RAM (page cache)
│    → raises MSI-X interrupt → driver → kernel
│    → kernel copies to user buf, wakes process
{% endcomment %}

### **2.1. Kernel**

<p style="margin-bottom: 12px;"> </p>


{% comment %}
linux/
├── arch/           # architecture-specific (x86, arm64, riscv, ...)
│   ├── x86/
│   │   ├── boot/           # bootloader handoff
│   │   ├── kernel/         # trap handlers, syscall entry, context switch
│   │   ├── mm/             # page table format, TLB flush
│   │   └── include/        # register layouts, interrupt tables
│   └── arm64/
│       └── ...
│
├── kernel/         # portable: process lifecycle and scheduling (§3.1)
│   ├── fork.c              # do_fork() → creates new task_struct
│   ├── exit.c              # do_exit() → teardown, reparent children
│   ├── signal.c            # signal delivery and handling
│   ├── exec.c              # execve() → replaces address space with new binary
│   └── sched/              # CFS, EEVDF (pick next task_struct to run)
│
├── mm/             # portable: virtual memory (§3.2)
│   ├── page_alloc.c        # buddy allocator (physical page frames)
│   ├── mmap.c              # mmap(), vm_area_struct management
│   ├── filemap.c           # page cache (read/write pages for file I/O)
│   ├── swap.c              # swap-out/swap-in evicted pages
│   └── memory.c            # page fault handler (demand paging)
│
├── fs/             # portable: filesystem and file descriptors (§3.3)
│   ├── open.c              # sys_open() → allocates fd, creates struct file
│   ├── read_write.c        # sys_read/sys_write → dispatches via VFS
│   ├── namei.c             # path resolution (traverses dentry/inode tree)
│   ├── inode.c             # inode allocation and lifecycle
│   ├── ext4/               # on-disk filesystem implementation
│   ├── nfs/                # network filesystem (remote inodes over RPC)
│   ├── proc/               # procfs (/proc/pid/maps, /proc/cpuinfo)
│   └── devpts/             # pseudo-terminal device nodes
│
├── block/          # I/O scheduling between fs/ and drivers/
│   ├── blk-mq.c            # multi-queue block layer (request merging, ordering)
│   └── elevator.c          # I/O schedulers (mq-deadline, BFQ, none)
│
├── net/            # portable: TCP/IP stack, socket layer
├── drivers/        # device drivers (gpu, net, block, usb, ...)
├── include/        # kernel-wide headers
└── init/           # main.c → start_kernel() → PID 1

At boot, start_kernel() in init/ runs once and sets up:
  arch/x86/kernel/      trap table (IDT), syscall entry point (MSR_LSTAR)
  kernel/sched/         scheduler (picks first task to run)
  mm/                   page allocator, slab caches
  fs/                   mounts root filesystem via VFS
  drivers/              probes and initialises hardware
  init/                 execs /sbin/init (PID 1)

At runtime, the kernel only runs when entered via:
  syscall instruction   → arch/x86/entry/ → dispatches to kernel/, fs/, net/, mm/
  hardware interrupt    → arch/x86/kernel/irq → dispatches to drivers/
{% endcomment %}

A [kernel](https://www.josehu.com/technical/2021/05/24/os-kernel-models.html) is a compiled binary (i.e. C, with Rust accepted into Linux since 6.1) built for a specific CPU architecture which remains resident for the lifetime of the machine, managing hardware on behalf of user programs: process scheduling, memory management, file systems, networking, and device control. It maintains all system state in C structs: what programs run (i.e. processes), where they live in memory (i.e. pages), and what they read/write (i.e. file descriptors). While it manages hardware through interrupt handling, device registers, and DMA, its codebase has architecture-specific code (e.g. *arch/x86/*, *arch/arm64/*) alongside portable C code (e.g. *kernel/*, *mm/*, *fs/*).

At power-on, firmware ([BIOS]()/[UEFI]()) performs the power-on self-test (POST) and hands over to a [bootloader]() (e.g. GRUB), which loads the kernel image into RAM. The kernel's *start_kernel()* then runs once, installing the trap table and syscall entry point, starting the scheduler and page allocator, probing devices, and mounting the root file system (first an [initramfs](), a temporary in-RAM filesystem carrying the drivers and tools needed to reach the real disk), before executing */sbin/init* as [PID 1](). From that moment the kernel never launches a program of its own accord, as every later process descends from PID 1 by fork.

Despite its permanence, the kernel is not a process. It holds no PID and no run-queue entry, existing instead as a library of handlers mapped into the upper half of every process's address space, so entering it is a [mode switch]() within the current process rather than a context switch to another. It executes only when entered via a syscall, a fault, or an interrupt, and otherwise costs no CPU. The exceptions are kernel threads such as *kswapd*, which the kernel spawns for background housekeeping and *ps* shows in square brackets.

{% comment %} 
- https://www.youtube.com/watch?v=ZmPIxfCggFw 

the kernel launches PID 1 and does not concern itself with what init does afterward; everything above (shell, desktop, services) is user space, and the user-space service infrastructure (init/systemd) is what defines different Linux distributions 
{% endcomment %}

Its architecture varies in how much code runs privileged. [Monolithic kernels]() (e.g. Linux) place all services in a single binary for fast in-kernel function calls, and so a single bug can crash the entire system. [Microkernels]() (e.g. seL4) preserve scheduling, IPC, and memory management privileged, running other kernel components as user-space servers at the cost of IPC overhead. [Hybrid kernels]() (e.g. XNU on macOS) keep performance-critical services (e.g. file system, networking, graphics) in kernel space.<!-- Note: macOS is the full OS (kernel + frameworks + GUI); XNU is its kernel (Mach microkernel + BSD monolithic layer). Similarly, "Linux" is strictly the kernel, while Ubuntu/Fedora/etc. are the full OS distributions built around it. Windows NT is the kernel; "Windows" is the OS. --> The distinction matters most for [device drivers](), code that translates generic I/O requests into hardware-specific operations, as they are highly crash-prone components.

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/monolithic_kernel.png" width="400" height="320"> <a href="http://www.haifux.org/lectures/86-sil/kernel-modules-drivers/kernel-modules-drivers.html" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Drivers are 3 to 7× buggier than the rest of the kernel (Chou et al., 2001).</div> </div>

<!-- - <div style="position: relative; display: inline-block; background-color: white;"> <img src="https://leimao.github.io/images/blog/2021-06-18-Microkernel-VS-Monolithic-Kernel-OS/OS-structure.svg" width="500" height="250"> <a href="https://leimao.github.io/blog/Microkernel-VS-Monolithic-Kernel-OS/" target="_blank" style="position: absolute; top: 0px; left: 4px; font-size: 11px;">[src]</a> </div> -->

### **2.2. Shell**

<p style="margin-bottom: 12px;"> </p>

User programs reach kernel services only through system calls, which every process issues via library wrappers, and the user's own point of entry is the [shell](), a command interpreter that parses input and dispatches the corresponding syscalls. The shell is a user-space process which repeatedly reads a command, forks a child, execs the binary, and waits for completion. CLI shells (e.g. Bash, [Zsh](https://github.com/ohmyzsh/ohmyzsh/wiki/Cheatsheet)) build on this loop with scripting, I/O redirection, job control, and process substitution. A pipeline such as *ls \| grep foo* compiles into the target syscalls: *fork()*, *pipe()*, *dup2()*, and *exec()*, orchestrated by the shell before any program executes. Graphical desktop environments (e.g. Aqua, GNOME) expose the same interface visually.

Before any fork, the shell rewrites the command line through a fixed sequence of expansions. [Parameter expansion]() replaces *$HOME* with the variable's value, [command substitution]() replaces *$(git branch)* with that command's output, and [pathname expansion]() (globbing) replaces *\*.py* with matching file names, so the program receives finished argument strings and never sees the notation. Variables are local to the shell process until [export]() marks them as [environment variables](), a key=value block that *execve()* hands to every child, which is how *PATH* reaches each program the shell launches. The inheritance runs one way only, as a child may alter its own copy but never the parent's.

A user today opens not the shell but a [terminal emulator]() (e.g. Ghostty, iTerm2), a GUI application that emulates the hardware terminals of the 1970s (e.g. the VT100, whose escape codes survive). Its role is presentation, as it draws glyphs, translates keystrokes into bytes, and interprets [escape sequences]() for colour and cursor movement, whereas the shell runs inside as a child process wired to it through a [pseudo-terminal]() (pty). The kernel's pty device relays bytes both ways, so the emulator never parses a command and the shell never draws a pixel.

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/os_shell.gif" width="400" height="180"> <a href="https://docstore.mik.ua/orelly/unix/upt/ch01_02.htm" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Built-ins run inside the shell, vi takes over the terminal.</div> </div>

<!-- - <div style="position: relative; display: inline-block;"> <img src="../assets/blog/_parked/603/linux-kernel.gif" width="400"> <a href="https://litux.nl/mirror/kerneldevelopment/0672327201/ch01lev1sec2.html" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> -->


<!-- My setup looks as below. -->
<!---->
<!-- ``` -->
<!-- sungkim@macbook -->
<!-- ----------------------- -->
<!-- 🖥️          Ghostty -->
<!-- 🐚          Zsh (ohmyzsh) -->
<!-- ✏️          Neovim (LazyVim) -->
<!-- 🍺          Homebrew -->
<!-- 🔧          [lsd, bat, fzf, fd, ripgrep, ...] -->
<!-- ``` -->

### **2.3. System Call**

<p style="margin-bottom: 12px;"> </p>

User code executes in user mode and enters the kernel through a privilege transition. There are three causes: i) [system call]() (syscall): an intentional request by a program (e.g. *write()*, *fork()*), implemented via a [trap]() instruction (e.g. *syscall* on x86-64)<!-- that saves state and jumps to a kernel entry point; not every trap is a syscall (faults and breakpoints are also traps), but every syscall uses a trap -->; ii) [fault](): a synchronous exception raised by the CPU during instruction execution (e.g. page fault, division by zero), usually restartable once the kernel resolves the cause<!-- though some (e.g. invalid opcode) are fatal -->; iii) [interrupt](): an asynchronous signal from hardware (e.g. disk I/O completion, timer tick), whose handlers acknowledge the device and defer the rest (a softirq in Linux), and whose timer tick (every 1-10 ms) is what lets the kernel preempt running programs. <!-- Syscalls and faults are synchronous and handled in the context of the current process, whereas interrupts arrive at any time. On x86-64, syscalls enter via MSR_LSTAR, while faults and interrupts dispatch through the interrupt descriptor table (IDT). -->

The [syscall lifecycle](https://www.youtube.com/watch?v=H4SDPLiUnv4) on Linux x86-64 proceeds as follows. The program calls a libc wrapper (e.g. *write()*), which places the syscall number in [rax](https://www.cs.uaf.edu/2017/fall/cs301/lecture/09_11_registers.html) (1 for write) and arguments in [rdi](), [rsi](), [rdx](), then executes the *syscall* instruction. The CPU saves the instruction pointer (RIP → RCX) and flags (RFLAGS → R11), switches to kernel mode, and jumps to the entry point registered in MSR_LSTAR. The kernel indexes into a [syscall table]() by the number in rax, dispatches the handler (e.g. *sys_write*), places the return value in rax, and executes *sysret* to restore user mode. The program resumes unaware of the privilege transition.

[Standard libraries]() (e.g. libc) wrap these register conventions and trap instructions into portable function signatures, so programmers never issue syscalls directly. For example, C's *printf()*, for instance, formats and buffers in user space, then hands the bytes to *write()*. Python's *print()* sits a layer above, chaining through CPython's C runtime into the same libc. Windows exposes the same functionality through *WriteFile()* with a distinct ABI and trap mechanism (*syscall* on x64, *int 0x2e* on early NT, *sysenter* from XP onward). Cross-platform portability is achieved via standardised APIs (e.g. [POSIX]()) or runtime layers (e.g. JVM, Python interpreter).

Linux x86-64 defines ~450 system calls, each identified by a number in a syscall table spanning process control (*fork()*, *execve()*), file operations (*open()*, *read()*), memory management (*mmap()*, *brk()*<!-- used by malloc underneath -->), and networking (*socket()*, *connect()*). Fast syscalls like *getpid()* return immediately. [Blocking]() syscalls like *read()* or *accept()* may suspend the calling process, as the kernel marks it as waiting and schedules another until hardware signals completion via an interrupt. Each mode switch has a [direct cost]() of roughly 100-1000 ns in the save and restore, and a larger [indirect cost](), as the kernel's code and data evict the program's own from the caches and TLB, so the program runs slower after the return than it did before the call (Soares and Stumm, 2010). Performance-sensitive code therefore minimises crossings through buffered I/O, vectored operations (*readv()*/*writev()*), or batching interfaces like *io_uring*.

The boundary is crossed in the other direction by [signals](), the kernel's only upcall to a process. When a fault, a timer, or another process warrants notification, the kernel marks the signal pending and, on the target's next return to user mode, diverts execution into the registered handler before resuming where it left off. Ctrl-C is the everyday instance, as the pty driver turns the keystroke into SIGINT for the foreground process group. <!-- which terminates unless a handler catches it; a process may catch, ignore, or block most signals, whereas SIGKILL and SIGSTOP are unconditional --> Every keystroke thus completes one circuit, from emulator to shell to kernel and back to the prompt, and each layer speaks only to its neighbours, so any one of them, emulator, shell, or kernel, may be swapped without the rest noticing.

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/2024-01-02-syscalls.webp" width="375"> <a href="https://www.cs.uic.edu/~jbell/CourseNotes/OperatingSystems/2_Structures.html" target="_blank" style="position: absolute; bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Unix folds into read/write what Windows splits by object.</div> </div>

{% comment %}
Example: malloc uses syscalls internally

  void *malloc(size_t size) {
      void *block = search_free_list(size);   // user-space, no syscall
      if (block) return block;
      return sbrk(size);                      // wraps brk() syscall
      // large allocations use mmap() instead
  }

  void free(void *ptr) {
      add_to_free_list(ptr);                  // user-space, no syscall
      // kernel pages may never be released
  }

Most malloc/free calls never reach the kernel. The syscall only fires
when the allocator needs fresh pages. This is why malloc is a user-space
abstraction layered on top of kernel-managed virtual memory.
{% endcomment %}

<!--
SOURCE CODE (your_program.c)            ← exists only at development time
┌──────────────────────────────┐
│ #include <unistd.h>          │
│ int main() {                 │
│     write(1, "Hello", 5);    │
│ }                            │
└──────────────┬───────────────┘
               │ gcc compiles
               ▼
ELF BINARY (your_program) on disk       ← machine code, no C left
┌──────────────────────────────┐
│ mov rax, 1                   │
│ mov rdi, 1                   │
│ mov rsi, <addr of "Hello">   │
│ mov rdx, 5                   │
│ syscall                      │
└──────────────┬───────────────┘
               │ shell calls execve() → kernel loads binary into RAM
               ▼
RAM (virtual address space)             ← kernel created this space
┌──────────────────────────────┐
│ 0x401000: mov rax, 1         │  ← CPU fetches & executes these
│ 0x401004: mov rdi, 1         │
│ 0x401008: mov rsi, 0x402000  │
│ 0x40100c: mov rdx, 5         │
│ 0x401010: syscall ←──────────┼──── CPU trap: user → kernel mode
└──────────────────────────────┘
               │
               ▼
KERNEL (in its own region of RAM)
┌──────────────────────────────┐
│ sees: rax=1, rdi=1,          │  ← just register values
│       rsi=0x402000, rdx=5    │
│                              │
│ syscall_table[1] → sys_write │
│   find fd 1 → stdout → tty   │
│   copy 5 bytes from 0x402000 │
│   send to device driver      │
│   return 5 in rax            │
└──────────────┬───────────────┘
               │ sysret: kernel → user mode
               ▼
RAM (your program resumes)
┌──────────────────────────────┐
│ 0x401012: (next instruction) │  ← continues as if nothing happened
└──────────────────────────────┘

Kernel architecture determines how sys_write is handled internally:

    MONOLITHIC (Linux)                  MICROKERNEL (seL4)

    sys_write()                         kernel routes IPC message
      → vfs_write()                           │
      → ext4_write()                          ▼
      → block_driver()               ┌─────────────────────┐
      → disk hardware                │ FS SERVER (user space)│
                                     │   process the write   │
    all function calls               └──────────┬──────────┘
    same address space                     IPC message
    no mode switches                          │
                                              ▼
                                     ┌─────────────────────┐
                                     │ DISK SERVER (user sp.)│
                                     │   talk to hardware    │
                                     └──────────────────────┘

    Fast (direct calls)              Slow (multiple IPC hops)
    Risky (bug = full crash)         Safe (bug ≠ kernel crash)
-->

## III

---

{% comment %}
§III overview: what happens when you run ./a.out

  test.c                     §3.3 File                    §3.2 Virtual Memory         §3.1 Process
  ┌──────┐    gcc    ┌──────────────────┐   page fault   ┌──────────────────┐       ┌──────────────┐
  │ int  │ ───────→  │ inode \#42        │  ───────────→  │ page frame 0x7a  │       │ task_struct  │
  │ main │  compile  │   blocks: [1047] │   load to RAM  │   virtual: 0x401 │       │   pid: 101   │
  │ ...  │           │   size: 8192     │                │   physical: 0x7a │       │   state: RUN │
  └──────┘           │   perms: rwxr-x  │                │                  │       │   mm: ...    │
                     └──────────────────┘                └──────────────────┘       │   files: ... │
                         disk (4KB blocks)                    RAM (pages)           └──────┬───────┘
                                                                                          │
                     ┌─────────────────────────────────────────────────────────────────────┘
                     │
                     ▼
               ┌─────────────────────────────────┐
               │ CPU ready queue                  │
               │                                  │
               │  [task 101] → [task 42] → [task 7]  │
               │       ↑                          │
               │   scheduler picks next           │
               └─────────────────────────────────┘

  shell$ ./a.out
    1. shell calls fork()          → new task_struct (pid 101)        §3.1
    2. child calls exec("a.out")   → kernel resolves path via VFS     §3.3
    3. kernel maps binary to pages → page table entries created       §3.2
    4. first instruction faults    → kernel loads block from disk     §3.2 + §3.3
    5. scheduler dispatches task   → CPU executes from 0x401000      §3.1
{% endcomment %}

### **3.1. Process**

<p style="margin-bottom: 12px;"> </p>

<!--
§3.1 arc: what → how created → lifecycle → scheduling (mechanism → policy → Linux) → communication; memory layout → §3.2

{process} 4
  P1 — WHAT: program vs process (resource-owning) vs thread (scheduling unit); task_struct, LWP, main thread
  P2 — FORK: fresh vs fork (CoW), clone flags, returns twice
  P3 — EXEC/WAIT: exec + wait, zombie, orphan, pthread_join
  P4 — LIFECYCLE: states, ready/run queue (list or tree by policy), wait queues, per-core

{scheduling} 4
  P5 — MECHANISM: cooperative → preemptive (timer), context switch cost → time slice bound, policy vs mechanism (Hydra)
  P6 — POLICY: classical algorithms by run-queue shape (RR, SJF, HRN, priority + inversion → §604, MLFQ)
  P7 — LINUX I: O(1) (2003, MLFQ) → CFS (2007, vruntime, rb-tree, struct rq)
  P8 — LINUX II: EEVDF (2023, lag + virtual deadline) → sched_ext (2024); SCHED_NORMAL/FIFO/RR

{communication} 3
  P9 — IPC I: message passing (pipes, UDS vs TCP loopback, message queues)
  P10 — IPC II: shared memory vs message passing (sync, throughput, fds)
  P11 — COMPOSITION: fork inherits fd table, pipe + dup2 + exec → shell pipelines (ls | grep)

shape 4/4/3; memory layout (exec maps ELF segments) moved to §3.2 P2
-->

A program (§602#2.1) is <span style="color: red;">static</span>, machine code and initial data <span style="color: red;">in</span> an executable file that computes nothing until granted a processor and memory, <span style="color: red;">which is the OS's work</span>. A [process]() (i.e. resource-owning unit) is <span style="color: red;">one execution of a program, with</span> an isolated address space and its own kernel resources, so a <span style="color: red;">program</span> may run as several processes at once<!-- trim: each with its own state -->. A [thread]() (i.e. scheduling unit, what the kernel dispatches) shares the process's address space and fds but <span style="color: red;">keeps its own stack and registers<!-- PC, SP, flags --></span>. <span style="color: red;">In Linux, one *task_struct* (i.e. [process control block]()) represents both, threads of a process pointing to the same *mm_struct* and *files_struct*, so a thread is a process in all but what it shares, the [lightweight process]() (LWP) of [Solaris]() (1992) that *ps -L* still prints<!-- a kernel-scheduled entity beneath each user thread; see the Solaris figure below -->. Every process begins with a single [main thread]().</span><!-- dropped as duplicate of 'in all but what it shares': 'to enable concurrent execution without duplicating the address space'; 'The distinction between the two is therefore structural rather than fundamental' -->

{% comment %}
```c
// simplified Linux model: one struct for both processes and threads
// threads in the same process point to the same mm and files
typedef struct task_struct {
        int pid;
        int state;                     // READY, RUNNING, BLOCKED
        uint64_t pc, sp;               // program counter, stack pointer
        uint64_t regs[16];             // general-purpose registers
        void *stack_base;              // per-thread stack
        struct mm_struct *mm;          // address space (shared among sibling threads)
        struct files_struct *files;    // fd table (shared among sibling threads)
        struct task_struct *parent;
} task_struct;

// context switch: save current, load next
void context_switch(task_struct *old, task_struct *new) {
        save_registers(old);   // store CPU state -> old->regs, old->pc, old->sp
        load_registers(new);   // load new->regs, new->pc, new->sp -> CPU
        if (old->mm != new->mm)
                switch_mm(new->mm);  // swap page table (CR3), flush TLB
}
```

Solaris 2.x kept four structures where Linux keeps one:
  process (PCB)        address space, fd table, signal dispositions
  LWP                  the kernel-visible execution unit a user thread runs on
  kernel thread        the kernel's own schedulable unit, one per LWP, plus
                       daemons with no LWP (e.g. the page daemon)
  CPU                  per-core state, current thread, dispatch queue
Linux's task_struct is LWP and kernel thread in one, and the process is the
thread group whose members share mm and files. ps -L prints LWP, gdb says
"New LWP". What the split bought: user threads multiplexed m:n onto LWPs
(§604#2.2). What the merge gains: one scheduler, one structure, no SIGWAITING.
{% endcomment %}

Creating a process from scratch means allocating a fresh address space, page tables, and fd table. Unix avoids this with a two-step mechanism, fork then exec. [fork()]()<!-- kernel/fork.c --> duplicates the calling process via [copy-on-write]() (CoW), producing a child with a new PID that shares the parent's pages until either side writes, where both fork and *pthread_create()* reach the kernel as [clone()](), whose flags select what parent and child share, a copied address space making a process and a shared one a thread. The one call returns twice, 0 in the child and the child's PID in the parent, so one program branches into two roles, and which of the two runs first is the scheduler's choice.

The child then calls [exec()]() to load a new program, and the parent calls [wait()]() to block until the child terminates.<!-- dropped, duplicated in §2.2: when a user types ls, the shell forks → child execs /bin/ls → parent waits → next prompt. Commands like cd and export are built-in and run inside the shell process itself, since they must modify the shell's own state. --> A child that terminates before its parent calls *wait()* becomes a [zombie process](), its address space freed yet its *task_struct* retained to hold the exit status until the parent reaps it. Conversely, a child whose parent terminates first becomes an [orphan process](), which the kernel reparents to PID 1 or the nearest subreaper (*kernel/exit.c*) so it is still reaped. *pthread_join()* is the thread analogue of *wait()*, and an unjoined thread likewise keeps its stack<!-- trim: until joined or detached -->.<span style="color: red;"> Even with CoW, *fork()* copies the page tables, so spawning from a large process is slow, hence *posix_spawn()* (vfork-style on Linux), which Python's *subprocess* and Go's *os/exec* use beneath.</span>

<!-- e.g. 1: GUI application launch on macOS
  1. Finder forks
  2. Child execs /Applications/Safari.app/Contents/MacOS/Safari
  3. _start initialises C runtime
  4. _start calls main
  5. Safari runs
  Every program launch (terminal, file manager, dock) reduces to fork + exec.

e.g. 2: python script.py
  1. Shell forks
  2. Child execs /usr/bin/python3 with argv=["python3", "script.py"]
  3. _start initialises C runtime
  4. _start calls main (CPython's main)
  5. CPython's main initialises its own runtime (GC, import system, builtins)
  6. CPython reads and executes script.py
  Two layers of startup: _start (C) then CPython main (Python runtime) -->

Once created, each thread advances through a [life cycle]() of mutually exclusive states: new, ready (queued for CPU), running (dispatched), waiting (blocked on I/O or synchronisation), and terminated. Each transition updates a field in the thread's *task_struct*. For example, *read()* on a slow device moves the thread from running to waiting; the device interrupt moves it back. The kernel organises threads by state into [queues](), maintaining a [ready queue]()<span style="color: red;"> (i.e. the kernel's run queue, a list or tree as the policy dictates)</span> for threads awaiting CPU time and [wait queues]() for those blocked on events. On multicore, the scheduler keeps <span style="color: red;">per logical CPU</span> ready queues and rebalances load.<!-- SMT siblings (§601#1.2) form a scheduling domain sharing one cache; Fedorova, Seltzer, Small and Nussbaum (USENIX 2005) showed that pairing a CPU-bound with a memory-bound thread on siblings, using CPI as the hint, beats pairing like with like -->

- ...

{% comment %}
A daemon is a background process that runs continuously without user
interaction, typically started at boot by init/systemd and persisting
for the lifetime of the machine. The name comes from Unix tradition
(inspired by Maxwell's demon in thermodynamics, a background agent
that works autonomously).

Examples: sshd (listens for SSH connections), cron (executes scheduled
tasks), syslogd (collects system logs). They sit idle until triggered
by an event (incoming connection, timer, log message), then handle it
and go back to waiting.

The "d" suffix in Unix (sshd, httpd, systemd) stands for "daemon."
{% endcomment %}

The [CPU scheduler]() picks which ready thread runs on each core. [Cooperative scheduling]() relies on threads <span style="color: red;">yielding</span> the CPU<!-- via yield(), I/O, or sleep -->, so <span style="color: red;">one</span> that never yields starves <span style="color: red;">the rest</span>. [Preemptive scheduling](), <span style="color: red;">now universal, removes this via the timer interrupt</span><!-- every 1-10 ms -->. Each decision <span style="color: red;">is a [context switch](), saving</span> the current thread's CPU state<!-- PC, SP, registers --> into its *task_struct* and <span style="color: red;">restoring the next's</span>. <span style="color: red;">A switch within a process is cheap</span><!-- register swap, same address space -->, but <span style="color: red;">one across processes swaps the page table and flushes the TLB, reaching</span> 1-10 μs with the [cache pollution]() <span style="color: red;">it leaves</span><!-- the indirect cost, which dominates the direct register-save (Li, Ding, and Shen, 2007) --><span style="color: red;">, which bounds the [time slice](): long enough to dwarf the switch, short enough that most CPU bursts end within one of their own accord<!-- ~80%, Silberschatz's rule of thumb -->, hence 1-100 ms. The switch and the timer are [mechanisms]() and stay fixed, whereas which thread runs next is a [policy]() swappable beneath them, a separation first stated for Hydra (1975).</span><!-- moved to hidden, belongs to §604: the same arithmetic decides whether a block is worth hiding, as the detour to another thread and back costs two switches, so only a longer idle pays for it --><!-- trim: a separation that page replacement repeats --><!-- Levin et al., Policy/mechanism separation in Hydra, SOSP 1975 --><!-- minimising the number of switches is another policy; see thread pools, event loops, coroutines (§604) -->

Classical scheduling algorithms formalise the choice, <span style="color: red;">each fixed by how the run queue is organised</span>. [Round robin]() (RR) <span style="color: red;">cycles through a FIFO</span> with a fixed time quantum. [Shortest Job First]() (SJF) <span style="color: red;">orders the queue by expected [CPU burst]()</span>, minimising average wait at the risk of starving long jobs. [Highest Response Ratio Next]() (HRN) mitigates this via $(w + s) / s$ ($w$ = waited, $s$ = est. service time), so long waiters eventually win. [Priority scheduling]() dispatches the highest priority, <span style="color: red;">[starving]() low-priority threads</span> unless [aging]() boosts them<span style="color: red;">, or [inverting]() under a lock (§604#3.4)</span>. [Multi-level feedback queues]() (MLFQ) unify these with <span style="color: red;">one queue per priority, moving a thread by its behaviour</span> (I/O-bound promoted).

In practice, Linux blends these into a fair scheduler. <span style="color: red;">Its [O(1) scheduler]() (2.6.0, 2003) was an MLFQ: 140 priority lists (0 to 99 real-time, 100 to 139 by nice) in an active and an expired array, a bitmap making select constant time, and a quantum of 200 ms down to 10 ms by priority in 2.6.0, but its sleep-time heuristic for spotting interactive tasks misjudged, so the</span> [Completely Fair Scheduler]() (CFS, <span style="color: red;">2.6.23, 2007, </span>*kernel/sched/*) <span style="color: red;">replaced it with</span> a per-thread [virtual runtime]() that advances inversely with its weight (i.e. set by the [nice]() value, lower nice meaning higher weight), dispatching the smallest from <span style="color: red;">its per-core run queue (*struct rq*), a red-black tree</span> ($O(\log n)$).

<span style="color: red;">CFS's accounting outlived it. </span>[EEVDF](https://docs.kernel.org/scheduler/sched-eevdf.html) (Earliest Eligible Virtual Deadline First<span style="color: red;">, Stoica and Abdel-Wahab, 1995</span>) <span style="color: red;">took over in kernel 6.6 (2023), keeping the virtual runtime and the tree but choosing by deadline: each thread's lag (i.e. the service it is owed against an ideal fair share) marks it eligible when non-negative, and the scheduler picks the earliest virtual deadline among the eligible, which bounds latency where CFS only bounded fairness. Since 6.12 (2024), *sched_ext* lets a BPF program supply a scheduling class beside it, the default untouched. All of this is</span> *SCHED_NORMAL*; real-time tasks use *SCHED_FIFO* or *SCHED_RR* with fixed priorities that preempt normal threads.


<!-- Pre-socket Unix IPC was fragmented:
  - Pipes (1969): unidirectional, parent-child only
  - FIFOs (named pipes): unidirectional, any processes, but no datagrams
  - System V IPC (1983): message queues, shared memory, semaphores — separate API, not fd-based
  - Signals: asynchronous but carry no data payload

BSD 4.2 (1983) unified local and network communication under the socket API:
  AF_UNIX (local) and AF_INET (network) share the same interface,
  so the same code works locally and over the network by changing the address family.

Not covered in the visible text:
  - Semaphores: synchronisation primitive, not data exchange — belongs in §604 (concurrency)
  - Signals: asynchronous notification with no data payload — covered briefly in §1.2

IPC methods summary:
  | Method          | Data exchange? | Covered in    |
  |-----------------|---------------|---------------|
  | Shared memory   | yes           | §3.1 (here)   |
  | Message passing | yes (category)| §3.1 (here)   |
  | Pipes           | yes           | §3.1 (here)   |
  | Sockets (UDS)   | yes           | §3.1 (here)   |
  | Message queues  | yes           | §3.1 (here)   |
  | Semaphores      | no (sync)     | §604          |
  | Signals         | no (notify)   | §1.2          | -->

- ...

[Inter-process communication](https://www.youtube.com/watch?v=Y2mDwW2pMv4&list=PL9vTTBa7QaQPdvEuMTqS9McY-ieaweU8M&index=4) (IPC) carries data across the isolated address spaces of running processes. [Message passing]() hands it to the kernel via pipes, [Unix domain sockets]() (UDS), or message queues. UDS skips the network stack that TCP over loopback walks, addressed by a file path (e.g. _/var/run/docker.sock_)<!-- rather than an (IP, port) pair -->.<span style="color: red;"> A pipe is a bounded kernel buffer<!-- 64 KB on Linux -->, so a full one blocks the writer and an empty one the reader, [backpressure]() for free, and writing after the reader closes raises *SIGPIPE*. Pipes and stream sockets carry bytes without record marks, so the receiver frames them (§605); datagram sockets and message queues keep boundaries. Either way data is copied in on *write()* and out on *read()*, the price of kernel-side synchronisation.</span>

[Shared memory]()<span style="color: red;"> instead</span> maps the same physical pages into multiple address spaces, avoiding the copy<!-- Chrome passes rendered bitmaps from renderer to browser process this way --><span style="color: red;">: the page-table work is paid once at setup, after which access is ordinary loads and stores, so shared memory wins for large or repeated transfers and message passing for small or infrequent ones. The pages carry no ordering, though, so the processes synchronise themselves with a process-shared mutex or semaphore (§604#3.3), the debt the kernel had been paying. System V names a segment by key (*shmget()*), POSIX by path (*shm_open()* then *mmap()*) through a file descriptor, which is why *ls /dev/shm* lists it. PostgreSQL's shared buffers work this way, every backend process mapping the same cache (§606#3.3).</span><!-- dropped as now said in full: 'Message passing is simpler (the kernel handles synchronisation), but shared memory offers higher throughput since data never crosses the kernel boundary. Message passing reaches these through file descriptors, whereas shared memory takes one only to establish the mapping' -->

<!-- TCP loopback vs UDS:
  TCP over loopback (127.0.0.1):
    Process A → socket → TCP → IP → loopback → IP → TCP → socket → Process B
                          ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
                          full network stack, even though data never leaves the machine

  UDS (/var/run/docker.sock):
    Process A → socket → kernel buffer → socket → Process B
                          ^^^^^^^^^^^^^^
                          direct copy, no protocol overhead -->

*fork()* duplicates the parent process's fd table, and *exec()* preserves it<!-- except fds marked FD_CLOEXEC, which are closed on exec -->, so a child process inherits all open file descriptors. This inheritance is the mechanism behind shell [I/O redirection]() and [pipes](), where *pipe()* creates a pair of fds connected by a kernel buffer and *dup2(oldfd, newfd)* copies one fd onto another slot, replacing what was there. To build *ls | grep foo*, the shell creates a pipe, forks twice, uses *dup2()* to replace each child's stdout or stdin with the appropriate pipe end, then calls *exec()* in each child. Neither *ls* nor *grep* contains any redirection logic; both simply read from fd 0 and write to fd 1 as usual.
<!-- mmap() offers a different composition: instead of copying bytes via read(), it maps file-backed page-cache pages directly into the process's address space, letting page faults serve as implicit I/O (e.g. np.memmap). -->

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/ipc.webp" width="250"> <a href="https://www.w3schools.in/operating-system/interprocess-communication-ipc" target="_blank" style="position: absolute; bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Binder (Android) and Mojo (Chrome) both chose messages.</div> </div>

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/unix_pipe.png" width="300"> <a href="https://programmer-eun.tistory.com/72" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">fd 1 and fd 0 meet in the pipe, fd 2 stays on the terminal.</div> </div>


### **3.2. Virtual Memory**

<p style="margin-bottom: 12px;"> </p>

<!--
§3.2 arc: why → how → can it scale? → runtime → bridge to §3.3

{why}
  P1 — WHY: VM interposes MMU+TLB, giving isolation, sharing (CoW), overcommit
  P2 — LAYOUT (from §3.1): exec maps ELF segments (text/data/heap/stack), ld.so, _start

{how + scalability}
  P2 — HOW: pages/frames (4 KB), page table, translation [p|d] → [f|d], PTE as metadata (PPN, present, rwx), context switch (CR3)
  P3a — PROBLEM: fragmentation trade-off, flat table math ($2^{N-P+E}$), 512 GB on x86-64, prohibitive
  P3b — SOLUTION: multi-level allocates only populated subtrees, TLB amortises cost, miss → walk

{runtime + bridge}
  P4 — RUNTIME: demand paging, page fault → allocate/load from disk, replacement, thrashing
  P5 — BRIDGE: page cache, mmap (np.memmap), swap → §3.3
-->

A linker bakes absolute addresses into the binary (§602#2.1), and a program consumes them densely, as code falls through to the next instruction and arrays are indexed off a base. Run directly on physical memory (a flat, byte-addressable array, §601), a process is therefore one immovable contiguous block, and memory fragments into holes too small to reuse as such blocks come and go.

[Virtual memory](https://www.cs.rpi.edu/academics/courses/fall04/os/c12/) dissolves both constraints with one indirection, a hardware translation layer (e.g. MMU + TLB) through which each process sees a large, contiguous address space of its own rather than physical memory. Modern general-purpose OSes leverage the abstraction, where the kernel maintains the mapping for the hardware to enforce it on every memory access, as it allows i) isolation: one process cannot access another's memory; ii) sharing: common pages mapped without duplication, with CoW deferring copies until a write occurs; and iii) overcommitment: total virtual allocation may exceed physical capacity, backed by disk.

<span style="color: red;">That address space is laid out by *exec()* (§3.1), which</span> reads the executable header (e.g. ELF, §602) and maps its segments into <span style="color: red;">it</span>. i) [text](): machine code, read-only and shareable via CoW; ii) [data/BSS](): initialised and zero-initialised global and static variables; iii) [heap](): growing upward via *brk()* / *mmap()*; iv) [stack](): growing downward for local variables and [function frames](); Notice that dynamically linked shared libraries are mapped between heap and stack by the runtime linker (_ld.so_), allowing multiple processes to share a single copy in physical memory (§602). Execution then begins at the entry point _\_start_, which initialises the C runtime and calls _main_.

- <div style="display: inline-block;"> <div style="position: relative; background-color: white; display: inline-block;"> <img src="../assets/blog/603/2024-01-memory.png" width="475"> <a href="https://www.linkedin.com/pulse/c-memory-layout-naveen-suppala/" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Each local sits at a fixed offset from the frame pointer.</div> </div>

{% comment %}
Core idea: The CPU sees virtual addresses, DRAM uses physical addresses,
and the MMU sits between them translating one to the other using rules the kernel wrote.

Why:
  Without translation, every program would directly access DRAM. Program A could
  read Program B's data. Two programs couldn't both use address 0. The OS would
  have to manually arrange every program to fit in RAM without overlapping.

How (division of labour):
  KERNEL (software, runs occasionally):
    "Page 3 of Process 1 lives in frame 7"
    → writes this into a page table in DRAM
    → loads page table address into CR3

  MMU (hardware, runs on EVERY memory access):
    CPU says: "read virtual address 0x3A04"
    MMU says: "page 3, offset 0xA04 → look up page table → frame 7"
    DRAM receives: "read physical address 0x7A04"

              Kernel (software)                    MMU (hardware)
  When        process creation, context switch,    every single memory access
              page fault
  Does what   writes PTEs, loads CR3,              reads page table, translates
              allocates frames                     address
  Speed       slow (runs as code on CPU)           fast (~1 cycle with TLB hit)
  Analogy     city planner who draws the map       GPS that reads the map in real time

The kernel is the author. The MMU is the enforcer.

Address bit split:
  virtual address = [p | d]  →  physical address = [f | d]

  upper bits = page number (p) → selects which page → determines total pages in address space
  lower bits = offset (d) → which byte within that page (0 to 4095 for a 4 KB page)
                             the offset is the same in both virtual and physical addresses
                             because pages and frames are the same size

  4 KB page → 2^12 = 4096 bytes → 12 bits needed for offset
  remaining bits select the page:
    32-bit: 20-bit p (2^20 ≈ 1M pages) + 12-bit d
    48-bit: 36-bit p (2^36 ≈ 64B pages) + 12-bit d
{% endcomment %}

The kernel partitions virtual address space and physical memory into fixed-size [pages]() and [frames](), respectively, typically 4 KB<!-- chosen to match disk block size -->. Each process $i$ is given a [page table](https://ece-research.unm.edu/jimp/310/slides/os_essentials.html) that materialises a partial function $\pi_i : V \rightharpoonup P$ from virtual page numbers to physical frame numbers, which restates the three guarantees above formally, i.e. isolation means process $i$ reaches only $\mathrm{im}(\pi_i)$, sharing and CoW are kernel-controlled overlaps of the images, and overcommitment means $\sum_i \lvert \mathrm{dom}(\pi_i) \rvert$ may exceed the number of physical frames.

On each memory access, the MMU splits the virtual address into a page number and an offset, looks up the page number in the table, and replaces it with the physical frame number. Each [page table entry]() (PTE) is per-page metadata that records the physical frame number, a present bit that triggers a page fault<!-- when cleared -->, and permission flags (rwx). On context switch, the kernel updates the [page table register](), e.g. {x86: CR3, ARM: TTBR}, to point to the new process's table.

{% comment %}
Concrete address translation example (4 KB pages, 32-bit for simplicity):

  Virtual address: 0x00003A04  (= 14852 in decimal)

  Step 1: split into VPN + offset
    page size = 4096 = 2^12, so lower 12 bits = offset within page
    0x00003A04 = 0000 0000 0000 0000 0011 1010 0000 0100
                 |_______ VPN = 3 _______| |_ offset = 0xA04 (2564) _|

    VPN = 14852 ÷ 4096 = 3  (page 3)
    offset = 14852 mod 4096 = 2564

  Step 2: look up PTE for VPN 3
    page_table[3] = { PPN: 7, present: 1, permissions: rw- }

  Step 3: construct physical address
    physical address = PPN × 4096 + offset = 7 × 4096 + 2564 = 31236
    in hex: 0x7A04

  Summary:
    virtual  0x00003A04  →  page 3, offset 0xA04
    PTE[3]  →  frame 7
    physical 0x00007A04  →  frame 7, offset 0xA04

  The upper bits changed (3 → 7), the lower 12 bits (A04) pass through unchanged.
{% endcomment %}

Fixed-size paging naturally eliminates [external fragmentation]() at the cost of [internal fragmentation]()<!-- since a page is the minimum allocation unit; e.g. a 5 KB allocation wastes 3 KB of its second 4 KB page -->. However, the tables also reside in physical memory, and a naive flat table becomes impractical as the address space widens. For instance, let $N$, $P$, and $E$ denote the virtual address width<!-- not always the CPU word size; x86-64 uses 48 bits, not 64 -->, page size exponent, and PTE size exponent, respectively. A flat table with one entry per page costs $2^{N - P + E}$ B per process. On x86-64<!-- the upper 16 bits must be sign-extended (canonical form) --> (i.e. $N = 48$, $P = 12$, $E = 3$), this yields $2^{39}$ B = 512 GB of pre-allocated memory per process, regardless of actual usage, which makes a flat table prohibitive.

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="https://pages.cs.wisc.edu/~bart/537/lecturenotes/figures/s18.tlb.gif" width="400"> <a href="https://pages.cs.wisc.edu/~bart/537/lecturenotes/s17.html" target="_blank" style="position: absolute; top: 2px; right: 4px; font-size: 11px;">[src]</a> </div> -->

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block; background-color: white"> <img src="../assets/blog/603/virtual_memory_stallings.png" width="475"> <a href="https://stevengong.co/notes/Page-Table" target="_blank" style="position: absolute; bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Paging began on the Manchester Atlas (1962), to hide the drum.</div> </div>
  <p style="color: grey; font-size: 11px; margin-top: 0;">Stallings, <i>Operating Systems: Internals and Design Principles</i>, Fig. 8.2</p>

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="../assets/blog/_parked/603/virtual_memory_tlb.png" width="355"> </div> -->

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="../assets/blog/_parked/603/page_table.svg" width="315"> <a href="https://en.wikipedia.org/wiki/Page_table" target="_blank" style="position: absolute; bottom: -10px; right: 4px; font-size: 11px;">[src]</a> </div> -->

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="../assets/blog/_parked/603/virtual_memory.png" width="450"> <a href="https://wiki.osdev.org/X86_Paging" target="_blank" style="position: absolute; bottom: -8px; left: 4px; font-size: 11px;">[src]</a> </div> -->

[Multi-level page tables]() solve the flat table problem by partitioning the virtual address into multiple index fields, each selecting an entry in a successively deeper table. Only subtrees covering populated regions are allocated, making each process's page table cost proportional to actual usage. x86 (32-bit) uses a 2-level hierarchy<!-- page directory + page table -->, requiring two memory reads per translation; x86-64 extends this to 4 levels<!-- PGD → PUD → PMD → PTE --> for wider address spaces. However, multiple memory reads per translation is still expensive, so the TLB (§601#1.3) caches recent translations. It is effective because programs exhibit strong locality: a single 4 KB page holds many instructions, so consecutive accesses frequently result in a [TLB hit](). A [TLB miss]() triggers the full page table walk, and a [TLB flush]()<!-- e.g. on context switch --> invalidates all cached entries.
<!-- Context switch → kernel writes new CR3 → TLB flush (all entries invalidated)
     → first access to each page → TLB miss → full page table walk → cache result in TLB
     → subsequent accesses to same page → TLB hit (fast, ~1 cycle)
     → TLB gradually warms up as process runs
     Modern CPUs mitigate with PCID (Process Context Identifiers), tagging TLB entries per process --> <!-- Modern CPUs support larger page sizes (e.g. 2 MB or 1 GB) to reduce address translation overhead, at the cost of increased internal fragmentation. -->

Physical frames are not allocated until first accessed, a strategy called [demand paging](). When a process touches an unmapped page, i.e. evaluates $\pi_i$ where it is not yet materialised, the CPU raises a [page fault]() (*mm/memory.c*) and the kernel extends the map by allocating a frame, either zero-initialising it or loading content from disk. The handler extends the map only where a mapped region claims the address, and a fault outside every region is a bug rather than a demand, answered with SIGSEGV instead of a frame, the [segmentation fault]() that kills the process by default. If physical memory is exhausted, a [page replacement]() policy (e.g. FIFO, LRU, Clock) evicts a victim frame. While this permits overcommitment, sustained faulting leads to [thrashing]().

In practice, virtual memory and file I/O are tightly coupled. The [page cache]() (*mm/filemap.c*) buffers disk blocks in RAM, so repeated reads of the same file resolve from memory rather than disk. [mmap()]() (*mm/mmap.c*) turns page faults into file reads, allowing *np.memmap* to access a large on-disk array as if it resided in memory, with the kernel paging in only the blocks actually touched. [Swap]() inverts this relationship, using disk as a backing store for memory pages with no file origin. In all three cases, the kernel moves data between RAM and disk in page-sized units, making the boundary between virtual memory and the file interface thinner than it appears.

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="../assets/blog/_parked/603/multi-lv-2.svg" width="350"> <a href="https://notes.eddyerburgh.me/computer-architecture/memory" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> -->

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block; background-color: white"> <img src="../assets/blog/603/multi_lv_pt.png" width="450"> <a href="https://stevengong.co/notes/Page-Table" target="_blank" style="position: absolute; bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">1024 entries of 4 B fill one 4 KB page, so tables page too.</div> </div>

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="https://userpages.umbc.edu/~squire/images/tlb1.jpg" width="450"> <a href="https://userpages.umbc.edu/~squire/cs411_l23.html" target="_blank" style="position: absolute; bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> -->

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="https://sam4k.com/content/images/2025/05/image-1.png" width="500" height="220"> <a href="https://sam4k.com/page-table-kernel-exploitation/" target="_blank" style="position: absolute;  bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> -->

<!-- - <div style="position: relative; display: inline-block; background-color: white"> <img src="../assets/blog/_parked/603/2024-01-02-pte.png" width="500" height="385"> <a href="https://sam4k.com/page-table-kernel-exploitation/" target="_blank" style="position: absolute;  bottom: -8px; right: 4px; font-size: 11px;">[src]</a> </div> -->


### **3.3. File System**

<p style="margin-bottom: 12px;"> </p>

<!--
§3.3 arc: fd interface (what programs see) → filesystem internals (how one fs works) → VFS (how multiple coexist) → generalisation

{interface}
  P1 — file = unstructured bytes, file system = naming + metadata layer, indirection, format-agnostic
  P2 — fd: uniform identifier, three layers (fd table → open-file table → inode), stdin/stdout/stderr
  P3 — read/write semantics: short read, EOF, blocking, lseek, close, stdio wrapping
  [IMAGE: three-layer fd diagram]

{filesystem internals}
  P4 — on-disk vs in-memory inode, data blocks, indirect pointers, ext2/ext3 math (~4 TB)
  P5 — directories (name → inode), hard/symbolic links, link count, permissions, ls -l

{unification}
  P6 — different back-ends + tradeoffs → VFS, in-memory inode = VFS object, file_operations dispatch
  P6b — journaling
  [IMAGE: VFS dispatch diagram]

{generalisation}
  P7 — fd evolution (files → pipes → sockets → devices), device drivers, /dev, /proc, /sys
  [IMAGE: fd routing diagram]
-->

<!--
Why "everything is a file" matters — the Chrome example:

  1. Launch: GUI calls fork()+exec() on the Chrome binary (a file on disk)
  2. Type:  keyboard interrupt → kernel driver → delivers keystrokes to Chrome's fd
  3. Send:  Chrome write()s to a TCP socket fd → network stack → NIC driver → Google
  4. Recv:  NIC receives packets → kernel reassembles → Chrome read()s the same socket fd

Every step uses the same fd interface: read(fd) for keyboard and network input,
write(fd) for network requests and screen output. The process never talks to
hardware directly — the kernel routes each fd to the right driver.
-->

<!-- Programs need data to persist beyond process lifetime. -->In Unix, a file is an unstructured sequence of bytes with no format imposed by the kernel<!-- pre-Unix systems like IBM OS/360 required programs to declare record formats (fixed-length, variable-length) and block sizes; Unix pushed all structure to user space -->, and a [file system]() is the software layer which organises files into a hierarchy of named paths, each associated with metadata (e.g. size, ownership, permission). The indirection between names and raw bytes is what maps files onto the raw blocks of a disk (§601#1.4), though the same interface extends to memory-backed (tmpfs), network-backed (NFS), and kernel-generated (/proc) file systems. Therefore, the kernel is format-agnostic, file extensions (e.g. *.txt*, *.py*) are merely a user-space convention, and *file(1)* inspects [magic bytes]() in the content to determine its type.

{% comment %}
The hierarchy in practice (FHS): an Ubuntu VM (Lima) as seen from ~, with a macOS folder mounted in.

/                                 ← root of everything
├── bin -> usr/bin                ← symlinks, legacy compatibility
├── boot                          ← kernel + bootloader
├── dev                           ← devices: /dev/sda, /dev/null, /dev/tty
├── etc                           ← config files (text)
│   ├── passwd                       users
│   ├── fstab                        what mounts where
│   └── apt/                         package sources
├── home
│   └── lima                      ← ~   YOU ARE HERE
│       ├── .bashrc                  your shell config
│       └── .ssh/
├── lib -> usr/lib
├── mnt
│   └── files  ══════════════╗    ← MOUNTED FROM YOUR MAC
│       └── environment/     ║        = ~/Desktop/code/gatech/6200
├── opt                      ║
├── proc                     ║    ← virtual: kernel state, size 0
│   ├── cpuinfo              ║
│   └── 1234/                ║        one dir per running process
├── root                     ║    ← root user's home
├── sys                      ║    ← virtual: devices, kernel knobs
├── tmp                      ║    ← scratch, wiped on reboot
├── usr                      ║    ← installed software
│   ├── bin/                 ║        gcc, git, valgrind
│   ├── lib/                 ║
│   └── share/               ║
└── var                      ║    ← changing data
    └── log/                 ║        cloud-init-output.log
                             ║
        ═════════════════════╝
                 │
   ┌─────────────┴──────────────┐
   │  macOS (your Mac)          │
   │  /Users/yongseongkim/      │
   │    Desktop/code/gatech/    │
   │      6200/                 │
   │        └── environment/    │
   └────────────────────────────┘
{% endcomment %}

{% comment %}
File system implementations are hardware-specific:

  Hardware              File systems                  Storage
  Disk/SSD (block)      ext4, btrfs, APFS, FAT32      persistent, block-addressed
  Raw NAND flash        JFFS2, YAFFS, F2FS            persistent, page/erase-block
  Memory (RAM)          tmpfs, ramfs                   volatile
  Network               NFS, CIFS/SMB                  remote
  None (kernel)         procfs, sysfs, devtmpfs        virtual (generated on read)

VFS unifies them all behind the same open/read/write/close interface.

Even on the same back-end, different filesystems make different tradeoffs:

                    ext4      btrfs      XFS
  Snapshots         No        Yes        No
  Copy-on-write     No        Yes        No
  Large file perf   Good      Good       Best
  Maturity          Best      Growing    Good
{% endcomment %}

Programs do not access a file directly but through a [file descriptor]() (fd), which *open()* issues for a path, *socket()* for a connection (4.2BSD, 1983), and *pipe()* for a pipe's two ends. Creation varies by endpoint, taking a path, an address, or nothing at all, whereas use is invariant, as *read()*, *write()*, and *close()* treat every fd alike. The kernel tracks it through three layers of data structures: per-process [fd table]() $\to$ system-wide [open-file table]() $\to$ in-kernel file object, and it returns the lowest available integer, so the first three fds on a fresh process are 0 ([standard input]()), 1 ([standard output]()), 2 ([standard error]()) by convention (POSIX).

<!--
USER SPACE
┌─────────────────────────────────────────────────────────┐
│  Program: read(3, buf, 4096)                            │
│                                                         │
│  stdio (FILE*) wraps fd with buffering                  │
│  Python open() wraps stdio                              │
└────────────────────────┬────────────────────────────────┘
                         │ syscall trap
═════════════════════════╪════════════════════════════════════
KERNEL                   ▼
┌─────────────────────────────────────────────────────────┐
│  fd interface                                           │
│                                                         │
│  per-process fd table     open-file table    in-memory  │
│  ┌───┬────────────┐      ┌──────────────┐    inode     │
│  │ 0 │ stdin  ────┼─────→│ offset, mode ┼──→ ┌──────┐ │
│  │ 1 │ stdout ────┼─────→│ offset, mode ┼──→ │ inode│ │
│  │ 2 │ stderr ────┼─────→│ offset, mode ┼──→ │      │ │
│  │ 3 │ file   ────┼─────→│ offset, mode ┼──→ │      │ │
│  └───┴────────────┘      └──────────────┘    └──┬───┘ │
│                                                  │      │
│  VFS dispatch layer                              │      │
│  ┌───────────────────────────────────────────────┘      │
│  │  file_operations struct (function pointers)          │
│  │                                                      │
│  ├──→ ext4_read()    ──→ block device (SSD/HDD)         │
│  ├──→ nfs_read()     ──→ network                        │
│  ├──→ tmpfs_read()   ──→ RAM                            │
│  ├──→ proc_read()    ──→ kernel generates on read()     │
│  └──→ pipe_read()    ──→ kernel buffer                  │
│                                                         │
│  individual filesystem (e.g. ext4)                      │
│  ┌─────────────────────────────────────────────┐        │
│  │  on-disk inode #42                          │        │
│  │  ├── size: 8192                             │        │
│  │  ├── owner: uid 1000                        │        │
│  │  ├── perms: rwxr-xr--                       │        │
│  │  ├── link count: 2                          │        │
│  │  └── block ptrs: [1047, 1048]               │        │
│  │                                             │        │
│  │  directory /home/user/                      │        │
│  │  ├── "data.csv"   → inode #42               │        │
│  │  ├── "backup.csv" → inode #42  (hard link)  │        │
│  │  └── "notes.txt"  → inode #87               │        │
│  └─────────────────────────────────────────────┘        │
│                          │                              │
│  device drivers          │                              │
│  ┌───────────────────────┘                              │
│  │ upward: fd interface                                 │
│  │ downward: register protocol, interrupts, DMA         │
│  └──→ /dev/sda, /dev/nvidia0                            │
│  └──→ /proc/cpuinfo, /sys/...  (no disk, generated)     │
└─────────────────────────────────────────────────────────┘
                         │
═════════════════════════╪════════════════════════════════════
HARDWARE                 ▼
┌──────────┐  ┌─────────┐  ┌────────┐  ┌────────┐
│ SSD/HDD  │  │   NIC   │  │  RAM   │  │  GPU   │
│ block    │  │ network │  │ tmpfs  │  │ /dev/  │
│ 1047,1048│  │         │  │        │  │nvidia0 │
└──────────┘  └─────────┘  └────────┘  └────────┘
-->

*read(fd, buf, n)* receives up to $n$ bytes and *write(fd, buf, n)* sends them. Both return the number of bytes transferred, which may be less than requested (a short read/write), and *read()* returning 0 signals [end-of-file]() (EOF). By default, *read()* on a source with no available data (e.g. an empty pipe) [blocks]() the calling process until bytes arrive or the write end closes. *lseek()* repositions the fd's offset for random access, and *close()* releases the fd, decrementing the reference counts at each layer. In practice, standard libraries (e.g. C's stdio) wrap fds in buffered handles (e.g. *FILE\**), and higher-level languages (e.g. Python's *open()*) add further abstraction.

<!-- ```c
// POSIX syscalls (low-level): raw fd, direct syscalls
int fd = open("data.csv", O_RDONLY);  // kernel picks fd (e.g. 3)
read(fd, buf, 4096);                   // developer just uses the int
close(fd);                             // kernel frees the entry

// stdio (standard C library): FILE* wraps fd with user-space buffering
FILE *f = fopen("data.csv", "r");     // internally calls open(), wraps fd in FILE struct
fgets(buf, sizeof(buf), f);            // buffered read
fclose(f);                             // closes underlying fd
// fileno(f) retrieves the underlying fd from a FILE*
``` -->

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/unix_file_system.png" width="400"> <a href="https://stackoverflow.com/questions/5256599/what-are-file-descriptors-explained-in-simple-terms" target="_blank" style="position: absolute; top: 4px; right: 6px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Separate opens get separate offsets, one inode.</div> </div>

<!--
"File" in Unix means any I/O endpoint exposed through a file descriptor:
  - Regular files: data on disk (.txt, .csv, .py)
  - Directories: files that map names to inodes
  - Device files: hardware as /dev/* (e.g. /dev/sda, /dev/null)
  - Sockets: network connections (TCP/UDP)
  - Pipes: byte streams between processes (ls | grep foo)
  - Symlinks: pointers to other files
  - Pseudo-files: /proc/cpuinfo, /sys/ (live kernel state, not on disk)
All accessed through the same open()/read()/write()/close() interface.

Example: Chrome downloading a file while terminal runs ls

Process: Chrome                   Process: Terminal (zsh)
  │                                 │
  ├── fd 0  → stdin (unused)        ├── fd 0  → keyboard (read keystrokes)
  ├── fd 1  → stdout (unused)       ├── fd 1  → terminal screen (write output)
  ├── fd 2  → stderr (log)          ├── fd 2  → terminal screen (write errors)
  ├── fd 5  → TCP socket (browsing) ├── fd 3  → pipe to child process (ls)
  ├── fd 8  → TCP socket (download) │
  └── fd 9  → /Downloads/app.dmg    Child Process: ls
              read(8) → write(9)      │
              read from network,      ├── fd 0  → inherited stdin
              write to disk           ├── fd 1  → pipe back to zsh (output)
                                      ├── fd 2  → inherited stderr
                                      └── fd 4  → /Users/you/ (readdir)

Each process has its own fd table. The kernel time-slices between them.
All interaction goes through the same read(fd)/write(fd) interface.

Every fd operation traps into the kernel, which looks up the fd and talks to hardware:

Process: Chrome (user space)
  │
  ├── read(5)  ─── syscall trap ──→ Kernel looks up fd 5 ──→ TCP socket ──→ NIC
  ├── read(8)  ─── syscall trap ──→ Kernel looks up fd 8 ──→ TCP socket ──→ NIC
  └── write(9) ─── syscall trap ──→ Kernel looks up fd 9 ──→ file ────────→ Disk

Process: zsh (user space)
  │
  ├── read(0)  ─── syscall trap ──→ Kernel looks up fd 0 ──→ keyboard
  ├── write(1) ─── syscall trap ──→ Kernel looks up fd 1 ──→ terminal screen
  └── read(3)  ─── syscall trap ──→ Kernel looks up fd 3 ──→ pipe ←─┐
                                                                     │
Child Process: ls (user space)                                       │
  │                                                                  │
  ├── read(4)  ─── syscall trap ──→ Kernel looks up fd 4 ──→ Disk   │
  └── write(1) ─── syscall trap ──→ Kernel looks up fd 1 ──→ pipe ──┘
-->

Given the uniform interface applicable to all I/O endpoints, each back-end<!-- block device, network, memory, kernel-generated --> has its own file system implementation. Specifically on disk, a file is represented as an [index node]() (inode) and [data blocks](). The on-disk inode is a per-file struct storing metadata<!-- size, ownership, timestamps --> and pointers to data blocks (fixed-size chunks, typically 4 KB) that hold the file's bytes; the kernel loads it into memory when the file is opened, producing the in-kernel file object in the three-layer model above.

Just as a flat page table cannot scale to a wide address space, a fixed set of direct pointers cannot address a large file. ext2 solved this with 12 direct pointers plus single-, double-, and triple-indirect blocks; ext3 retained this scheme and added [journaling](), yielding a maximum file size of $(12 + p + p^2 + p^3) \times b$, where $b$ is the block size and $p = b/4$ the number of pointers per block. With $b = 4$ KB and $p = 1024$, this gives ~4 TB, the addressing scheme's bound, though other 32-bit metadata caps ext3 file size at 2 TiB in practice. ext4 replaced indirect blocks with extents, raising the limit further.

{% comment %}
A 1-byte file still occupies one full 4 KB block (internal fragmentation).
An 8 KB file occupies two blocks:

  inode \#42
  └── block pointers: [1047, 1048]

  block 1047 (4 KB):  |n|a|m|e|,|a|g|e|\n|a|l|i|c|e|,|3|0|...| (4096 bytes; inode size field marks valid extent)
  block 1048 (4 KB):  |b|o|b|,|2|5|\n|c|h|a|r|l|i|e|,|2|8|...| (4096 bytes; inode size field marks valid extent)

  each byte = 8 bits, so at the lowest level it's all binary.
  "data block" is the filesystem's abstraction over the raw bytes.
  the inode stores which block numbers hold this file's data,
  and the disk controller knows how to fetch block 1047 from the
  physical medium (NAND flash for SSD, magnetic platter for HDD).
{% endcomment %}

The inode does not store the file name. A [directory]() is a file encoding a finite map from names to inode numbers; directories referencing other directories form the tree hierarchy (/, /home, /usr, ...)<!-- trim: that users navigate daily -->. On Linux, the [Filesystem Hierarchy Standard]() (FHS) standardises this layout (e.g. /bin, /etc, /home)<!-- trim: for essential binaries, configuration, user directories -->. Because names live in directory entries rather than inodes, multiple names can reference the same inode and renaming requires only updating the directory entry. A [hard link]() is a second name mapping to the same inode, making the map many-to-one; the inode tracks a [link count](), the size of its preimage, and the data is freed only when it reaches zero.

A [symbolic link]() (symlink) is a separate inode that stores a target path; unlike a hard link, deleting the target leaves a broken symlink. Each inode encodes a 9-bit permission field (read/write/execute $\times$ owner/group/other) checked on every operation. In *ls -l* output, a leading character indicates the inode type (*d* for directory, *l* for symlink, *-* for regular file), followed by the nine permission bits (e.g. *drwxr-xr--* for a directory readable by all, executable by owner and group, writable only by the owner).

{% comment %}
ls -l file type characters:
  d  directory
  l  symbolic link
  -  regular file
  b  block device (e.g. /dev/sda)
  c  character device (e.g. /dev/tty)
  p  named pipe (FIFO)
  s  socket
{% endcomment %}

<!-- "root" is overloaded in Unix:
     / (root directory) — the top of the filesystem tree
     root (root user) — the superuser with uid 0, unrestricted access
     Completely different concepts, same word. -->

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/fhs.webp" width="550"> <a href="https://www.reddit.com/r/linux/comments/8kt99k/the_file_system_hierarchy_standard_visualized_or/" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">FHS 3.0 (2015) is the latest, and distros have since merged /bin into /usr.</div> </div>

The preceding paragraphs describe one file system on one disk, but a single machine may mount ext4 on its local disk, NFS for a remote share, and tmpfs for scratch space simultaneously. Even on the same back-end, different file systems embody different design tradeoffs (e.g. ext4 vs btrfs vs XFS). Without a common dispatch layer, every syscall would need to know which file system it is talking to. A [virtual file system]() (VFS) solves this by providing a single abstraction layer through which all file system operations pass.

The in-kernel file object in the three-layer model is a VFS object, populated from the on-disk inode for disk-backed files or synthesised by the kernel for pipes, sockets, and pseudo-filesystems. Each filesystem registers a [file_operations]() struct whose function pointers implement *open*, *read*, *write* for that format; VFS dispatches every syscall through these pointers. [Mounting]() a FAT32 USB drive alongside APFS (Apple's default disk file system) requires no change to user-space code.

Every process resolves its binaries, libraries, and data relative to a root filesystem, and *pivot_root()* can change which filesystem tree a process sees as */*. A [union file system]() (e.g. OverlayFS, merged in Linux 3.18) stacks multiple directory trees, typically read-only lower layers and a single read-write upper layer, into one merged view via copy-on-write. Both primitives underpin containers (§607#2.1-2.2).

<!--
An inode is a fixed-size struct stored on disk for every file.
It holds everything *about* the file except the name:

  inode #42
  ├── type:        regular file
  ├── size:        8,192 bytes
  ├── owner:       uid 1000
  ├── permissions: rwxr-xr--
  ├── timestamps:  created, modified, accessed
  ├── link count:  2 (two names point here)
  └── block pointers: [block 1047, block 1048]  ← where the actual bytes live on disk

A directory is just a file that maps names to inode numbers:

  directory /home/user/
  ├── "data.csv"    → inode #42
  ├── "backup.csv"  → inode #42   ← hard link, same inode
  ├── "notes.txt"   → inode #87
  └── ".bashrc"     → inode #91

The name isn't in the inode. The inode is the file; the directory entry
is the name. Two names can point to the same inode (hard link), and
deleting a name just decrements the link count. The actual bytes are
freed only when the link count hits zero.

The HFS is the naming layer (the tree of paths).
The VFS is the dispatch layer (routes operations to the right handler).
Together: HFS resolves path → inode, inode tells VFS what kind of thing
it is, VFS dispatches to the right code (filesystem, driver, procfs).
-->

<!-- Libraries like Python's *fsspec* replicate the VFS pattern in user space, letting *pd.read_csv()* accept local paths, S3 URIs, or HTTP URLs behind the same API, but those go through user-space HTTP clients (*boto3*), not the kernel's VFS. Mounting S3 as a local path via [FUSE]() (*s3fs*, *goofys*) bridges the two, routing VFS calls through a user-space daemon to the S3 HTTP API. -->

{% comment %}
pipe() returns two fds pointing to one kernel buffer:
  Parent: fd 4 (write) ──→ pipe buffer ──→ fd 3 (read) :Child
  fork() duplicates the fd table, making cross-process pipes possible.

fd progression:
  files (1969)   → fd points to inode on disk
  pipes (1969)   → fd points to kernel buffer between processes
  sockets (1983) → fd points to network endpoint (IP, port)
  devices        → fd points to driver (/dev/*)
{% endcomment %}

The fd abstraction grew from files (disk I/O) $\to$ pipes (inter-process byte streams) $\to$ sockets (network endpoints, §605#2.2) $\to$ devices, each extending the same read/write interface to a new domain. In Unix, a file is therefore any I/O endpoint the kernel exposes through a file descriptor. [Device drivers]() bridge this abstraction to real hardware by implementing two contracts: upward, they conform to the kernel's file interface so that user-space sees a file descriptor; downward, they speak the device's register protocol, handle its interrupts, and manage its DMA buffers.

When installed, a driver registers with the kernel's bus subsystem (e.g. PCI), probes the device, and exposes it as a file in */dev* (e.g. */dev/sda* for a disk, */dev/nvidia0* for a GPU). Pseudo-filesystems like */proc* (originating in 8th Edition Unix, 1984) and */sys* expose live kernel and hardware state through the same interface. These files have no backing data on disk; the kernel generates their contents dynamically on each *read()*, making system introspection as simple as reading a file.

- <div style="display: inline-block;"> <div style="position: relative; display: inline-block;"> <img src="../assets/blog/603/vfs.png" width="400"> <a href="https://opensource.com/article/19/3/virtual-filesystems-linux" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> <div style="font-size: 11px; font-style: italic; color: #666; margin-top: 5px;">Sun built VFS in 1985 so that NFS could pass for a local disk.</div> </div>

<!-- <div style="position: relative; display: inline-block;"> <img src="../assets/blog/_parked/603/fd_general.png" width="450"> <a href="https://eng.libretexts.org/Under_Construction/Purgatory/Computer_Science_from_the_Bottom_Up_%28Wienand%29/0.02%3A_File_Descriptors" target="_blank" style="position: absolute; top: 4px; right: 4px; font-size: 11px;">[src]</a> </div> -->

<!-- tmpfs (/tmp) lives entirely in memory, not on disk.
     Temporary files disappear at reboot, avoiding device wear from frequent writes. -->

<!--
The same read(fd, buf, n) call, different sources of bytes:

  read(fd_file)       → kernel dispatches to filesystem → fetches from SSD
  read(fd_socket)     → kernel dispatches to TCP stack  → fetches from NIC
  read(fd_pipe)       → kernel copies from pipe buffer  → bytes from another process
  read(open("/proc/cpuinfo")) → kernel generates text   → live CPU info, not on disk
  read(open("/dev/urandom"))  → kernel generates bytes  → random number generator
  write(open("/sys/.../brightness"), "50") → kernel dispatches to driver → changes screen brightness

The application code is identical in every case. The kernel routes
the call to the right handler (filesystem, network stack, device driver,
or procfs) based on what the fd points to. This is why the abstraction
is powerful: the mechanism for moving bytes is uniform, regardless of
where they come from or go.

How data physically moves during read(fd, buf, 4096):

read(fd, buf, 4096)

USER SPACE                          RAM (physical)
┌──────────────┐
│ buf (virtual) │─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ┐
└──────┬───────┘                                                  │
       │ 1. syscall                                               │
═══════╪══════════════════════════════════════════════════════════╪═══
       ▼                                                          │
KERNEL                                                            │
┌──────────────┐     ┌─────────────────────┐                      │
│ fd table     │────→│ 2. page cache       │──── hit? ────────────│
│ fd → inode   │     │ (RAM buffer)        │     copy to buf  ────┘
└──────────────┘     └────────┬────────────┘
                              │ miss?
                              ▼
                     ┌─────────────────────┐
                     │ 3. driver           │
                     │  compute block #    │
                     │  allocate DMA buf   │
                     │  program DMA ctrl   │
                     │  submit command     │
                     └────────┬────────────┘
                              │
═══════════════════════════════╪══════════════════════════════════════
                              ▼
HARDWARE (SSD)       ┌─────────────────────┐
                     │ 4. NVMe controller  │
                     │  read NAND flash    │
                     │  DMA write to RAM ──┼──→ page cache buffer
                     │  raise interrupt    │        │
                     └─────────────────────┘        │
                                                    ▼
                                          5. kernel copies to buf
                                             returns to user space

The CPU never moves the data from the device. The device writes
directly to RAM via DMA. The CPU only orchestrates (sets up DMA)
and gets notified (interrupt). This is why DMA exists (§601#2.3).
-->

