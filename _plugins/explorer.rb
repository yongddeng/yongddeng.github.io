# My Computer's facts about each post (assets/js/explorer.js): the opening
# sentence, or what a post that opens on controls holds, its size and the date
# it was created, its own. Read from the markdown before anything renders, so
# every page's index carries all of them, and the same. And about each program (_programs): the
# note it draws for, its script's size, and its date.
module Explorer
  HIDDEN = /\{%-?\s*comment\s*-?%\}.*?\{%-?\s*endcomment\s*-?%\}|<!--.*?-->/m
  TEX = /(\$\$.+?\$\$|(?<!\\)\$[^$\n]+?(?<!\\)\$)/m

  module_function

  # The first paragraph of prose: after the title, past headings, rules and
  # markup, a quote mark dropped
  def opening(text)
    body = text.sub(/\A.*?^# [^\n]*\n/m, "")
    body.split(/\n\s*\n/).each do |para|
      lines = para.lines.map(&:strip).reject { |l| l.empty? || l =~ /\A(#|-{3,}|<|\{%|\|)/ }
      next if lines.empty?
      return sentence(plain(lines.map { |l| l.sub(/\A>\s?/, "") }.join(" ")))
    end
    ""
  end

  # Markdown to text outside the TeX, as kramdown would print it; inside
  # the TeX only kramdown's escapes are undone
  def plain(s)
    s.split(TEX).each_with_index.map do |part, i|
      next part.gsub(/\\([_*|])/, '\1') if i.odd?
      part.gsub(/!?\[([^\]]*)\]\([^)]*\)/, '\1').gsub(/<[^>]+>/, "")
        .gsub(/\*\*(.+?)\*\*|\*(.+?)\*|\b_(.+?)_\b|`(.+?)`/) { $1 || $2 || $3 || $4 }
        .gsub(/\\([\\`*_{}\[\]()#+\-.!|$])/, '\1')
        .gsub(/(\w)'/, "\\1’").gsub(/'(\w)/, "‘\\1").gsub(/"(\S)/, "“\\1").gsub(/(\S)"/, "\\1”")
        .gsub("...", "…").gsub(" -- ", " – ")
    end.join
  end

  # Up to the first full stop outside the TeX that is not an abbreviation's
  def sentence(s)
    s = s.sub(/\Atbd…\s*/, "")
    math = false
    s.each_char.with_index do |c, i|
      math = !math if c == "$" && (i.zero? || s[i - 1] != "\\")
      next if math
      if c == "." && i > 40 && (s[i + 1].nil? || s[i + 1] == " ") && s[[0, i - 6].max...i] !~ /(e\.g|i\.e|i\.i\.d|cf|vs|etc|aka)\z/
        return s[0..i]
      end
      return s[0...i] + "…" if i > 260 && c == " "
    end
    s
  end

  # A post's Size, a plausible 1995 file size from the words it shows, a video
  # deck's as a clip's would be (_includes/post-size.html)
  def size(post, text)
    words = text.gsub(/<[^>]+>/, " ").split.size
    post.data["icon"] == "video.svg" ? "#{words / 40 + 2}.#{words % 9}MB" : "#{words / 170 + 1}KB"
  end

  # When a document was created: its own date, from its name or front matter,
  # which places a post in its series rather than on the day it was written
  def created(doc)
    doc.date.strftime("%F")
  end

  # The programs open on controls rather than prose, so say in a sentence what they hold
  def about(site, post)
    case post.basename_without_ext
    when "mixtral"
      toy = site.data["mixtral"]
      "One decoder layer worked through in #{toy["steps"].size} steps, from the embedding to the LM head."
    when "decoders"
      d = site.data["decoders"]
      "#{d["models"].size} decoder models compared in #{d["parts"].size} parts, with a diff between any two."
    when "papers"
      d = site.data["papers"]
      "#{d["papers"].size} papers from #{d["venues"].size} venues, laid out by year and by what each builds on."
    when /videos/
      rows = post.data["rows"]
      "#{rows.sum { |r| (r["videos"] || []).size }} clips for #{rows.first["n"]} to #{rows.last["n"]}, a row a topic in the order of the series."
    end
  end
end

Jekyll::Hooks.register :site, :post_read do |site|
  site.posts.docs.each do |p|
    text = p.content.gsub(Explorer::HIDDEN, "")
    about = Explorer.about(site, p)
    p.data["explorer"] = {
      "lead" => about ? "" : Explorer.opening(text),
      "about" => about,
      "size" => Explorer.size(p, text),
      "created" => Explorer.created(p),
    }
  end

  # A program is its page and its script, beside it, so the script is its
  # Size; a note number that names no post or program fails the build
  programs = site.collections["programs"].docs
  programs.each do |x|
    name = x.basename_without_ext
    note = (site.posts.docs + programs).find { |p| p.data["title"].start_with?("#{x.data["note"]}.") }
    raise "#{x.relative_path}: note #{x.data["note"]} names no post or program" if x.data["note"] && !note
    x.data["description"] ||= Explorer.about(site, x)
    x.data["explorer"] = {
      "note" => note && { "title" => note.data["title"], "url" => note.url },
      "size" => "#{(File.size(File.join(site.source, "_programs/#{name}/#{name}.js")) / 1024.0).ceil}KB",
      "created" => Explorer.created(x),
    }
  end
end
